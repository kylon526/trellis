-- JES-1261: replace App release availability (active/deprecated/retired + sunset)
-- with a Published -> Retiring -> Retired workflow. Retirement winds down existing
-- production keys by a deadline; pg_cron completes due retirements.
-- LOCK TABLE needs an explicit transaction; the CLI does not wrap migrations in one.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

LOCK TABLE public.app_release_lifecycle, public.app_api_keys IN SHARE ROW EXCLUSIVE MODE;

-- Optional production key expiry. protect_app_key_target keeps it immutable after
-- issuance, so access cannot be extended by editing a key.
ALTER TABLE public.app_api_keys ADD COLUMN expires_at timestamptz,
  ADD CONSTRAINT app_api_keys_expiry_production CHECK(expires_at IS NULL OR kind='production');
CREATE INDEX app_api_keys_release_unrevoked ON public.app_api_keys(app_release_id)
  WHERE kind='production' AND revoked_at IS NULL;

ALTER TABLE public.app_release_lifecycle DROP CONSTRAINT app_release_lifecycle_status_check;
ALTER TABLE public.app_release_lifecycle
  ADD COLUMN retire_at timestamptz,
  ADD COLUMN retire_time_zone text,
  ADD COLUMN retirement_started_at timestamptz,
  ADD COLUMN retired_at timestamptz;

-- Convert existing availability. Deprecation and active both become Published;
-- an explicit or passed sunset is Retired; a future sunset becomes the deadline.
UPDATE public.app_release_lifecycle SET status='retired', retired_at=COALESCE(LEAST(sunset_at,updated_at),updated_at)
  WHERE status='retired';
UPDATE public.app_release_lifecycle SET status='retired', retired_at=sunset_at
  WHERE status<>'retired' AND sunset_at <= clock_timestamp();
UPDATE public.app_release_lifecycle SET status='retiring', retire_at=sunset_at, retire_time_zone='UTC', retirement_started_at=updated_at
  WHERE status IN ('active','deprecated') AND sunset_at > clock_timestamp();
UPDATE public.app_release_lifecycle SET status='published' WHERE status IN ('active','deprecated');
-- Retired releases hold no remaining production access.
UPDATE public.app_api_keys k SET revoked_at=l.retired_at, updated_at=clock_timestamp()
  FROM public.app_release_lifecycle l
  WHERE l.status='retired' AND k.app_release_id=l.app_release_id AND k.kind='production' AND k.revoked_at IS NULL;

ALTER TABLE public.app_release_lifecycle DROP COLUMN sunset_at;
ALTER TABLE public.app_release_lifecycle ALTER COLUMN status SET DEFAULT 'published',
  ADD CONSTRAINT app_release_lifecycle_status_check CHECK(status IN ('published','retiring','retired')),
  ADD CONSTRAINT app_release_lifecycle_retirement_state CHECK(
    (status='published' AND retire_at IS NULL AND retire_time_zone IS NULL AND retirement_started_at IS NULL AND retired_at IS NULL)
    OR (status='retiring' AND retire_at IS NOT NULL AND retire_time_zone IS NOT NULL AND retirement_started_at IS NOT NULL AND retired_at IS NULL)
    OR (status='retired' AND retired_at IS NOT NULL));
CREATE INDEX app_release_lifecycle_retiring ON public.app_release_lifecycle(retire_at) WHERE status='retiring';

-- Retirement is final, including for direct database writes.
CREATE FUNCTION public.protect_retired_app_release() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF OLD.status='retired' THEN RAISE EXCEPTION 'APP_RELEASE_RETIRED: retirement is final' USING ERRCODE='P2026'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_retired_app_release BEFORE UPDATE ON public.app_release_lifecycle
  FOR EACH ROW EXECUTE FUNCTION public.protect_retired_app_release();

DROP FUNCTION public.update_app_release_lifecycle(uuid,uuid,uuid,uuid,text,timestamptz);

-- Active production keys are unrevoked and unexpired (no expiry counts as unexpired).
CREATE FUNCTION public.app_release_active_key_count(p_release_id uuid,p_at timestamptz)
RETURNS integer LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT count(*)::integer FROM public.app_api_keys
  WHERE kind='production' AND app_release_id=p_release_id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > p_at)
$$;

-- Completes one retiring release when its deadline passed or no active key remains.
-- Lock order (lifecycle row, then keys) matches issuance, key changes, and run claims.
CREATE FUNCTION public.complete_due_app_release_retirement(p_release_id uuid)
RETURNS public.app_release_lifecycle LANGUAGE plpgsql SET search_path='' AS $$
DECLARE result public.app_release_lifecycle; now_at timestamptz:=clock_timestamp(); ends_at timestamptz;
BEGIN
  SELECT * INTO result FROM public.app_release_lifecycle WHERE app_release_id=p_release_id FOR UPDATE;
  IF NOT FOUND OR result.status<>'retiring' THEN RETURN result; END IF;
  IF result.retire_at <= now_at THEN ends_at:=result.retire_at;
  ELSIF public.app_release_active_key_count(p_release_id,now_at)=0 THEN ends_at:=now_at;
  ELSE RETURN result; END IF;
  UPDATE public.app_api_keys SET revoked_at=ends_at,updated_at=now_at
    WHERE kind='production' AND app_release_id=p_release_id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ends_at);
  UPDATE public.app_release_lifecycle SET status='retired',retired_at=ends_at,updated_at=now_at
    WHERE app_release_id=p_release_id RETURNING * INTO result;
  RETURN result;
END $$;

-- Scheduled sweep. Rows locked by an in-flight change are retried on the next run.
CREATE FUNCTION public.complete_app_release_retirements()
RETURNS integer LANGUAGE plpgsql SET search_path='' AS $$
DECLARE release_id uuid; result public.app_release_lifecycle; completed integer:=0;
BEGIN
  FOR release_id IN SELECT app_release_id FROM public.app_release_lifecycle WHERE status='retiring'
    ORDER BY retire_at FOR UPDATE SKIP LOCKED LOOP
    result:=public.complete_due_app_release_retirement(release_id);
    IF result.status='retired' THEN completed:=completed+1; END IF;
  END LOOP;
  RETURN completed;
END $$;

CREATE FUNCTION public.read_app_release_lifecycle(p_actor_id uuid,p_project_id uuid,p_app_id uuid,p_release_id uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE result public.app_release_lifecycle;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id
    WHERE p.id=p_project_id AND o.owner_user_id=p_actor_id FOR SHARE OF p,o) THEN
    RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  PERFORM 1 FROM public.app_release_lifecycle WHERE project_id=p_project_id AND app_id=p_app_id AND app_release_id=p_release_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'App release not found' USING ERRCODE='P0002'; END IF;
  result:=public.complete_due_app_release_retirement(p_release_id);
  RETURN to_jsonb(result)||jsonb_build_object('active_key_count',public.app_release_active_key_count(p_release_id,clock_timestamp()));
END $$;

-- Without active keys, retirement completes immediately; otherwise a future deadline is required.
CREATE FUNCTION public.retire_app_release(p_actor_id uuid,p_project_id uuid,p_app_id uuid,p_release_id uuid,
  p_retire_at timestamptz,p_time_zone text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE result public.app_release_lifecycle; now_at timestamptz:=clock_timestamp(); active integer;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id
    WHERE p.id=p_project_id AND o.owner_user_id=p_actor_id FOR SHARE OF p,o) THEN
    RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  PERFORM 1 FROM public.app_release_lifecycle WHERE project_id=p_project_id AND app_id=p_app_id AND app_release_id=p_release_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'App release not found' USING ERRCODE='P0002'; END IF;
  -- Locks the row and settles a retirement that is already due.
  result:=public.complete_due_app_release_retirement(p_release_id);
  IF result.status='retired' THEN RAISE EXCEPTION 'APP_RELEASE_RETIRED' USING ERRCODE='P2026'; END IF;
  IF result.status='retiring' THEN RAISE EXCEPTION 'APP_RELEASE_RETIRING' USING ERRCODE='P2027'; END IF;
  active:=public.app_release_active_key_count(p_release_id,now_at);
  IF active=0 THEN
    UPDATE public.app_release_lifecycle SET status='retired',retirement_started_at=now_at,retired_at=now_at,
      updated_at=now_at,updated_by=p_actor_id WHERE app_release_id=p_release_id RETURNING * INTO result;
  ELSE
    IF p_retire_at IS NULL OR p_time_zone IS NULL OR btrim(p_time_zone)='' THEN
      RAISE EXCEPTION 'RETIREMENT_DEADLINE_REQUIRED' USING ERRCODE='P2028'; END IF;
    IF p_retire_at <= now_at THEN RAISE EXCEPTION 'RETIREMENT_DEADLINE_INVALID' USING ERRCODE='P2029'; END IF;
    UPDATE public.app_release_lifecycle SET status='retiring',retire_at=p_retire_at,retire_time_zone=p_time_zone,
      retirement_started_at=now_at,updated_at=now_at,updated_by=p_actor_id
      WHERE app_release_id=p_release_id RETURNING * INTO result;
  END IF;
  RETURN to_jsonb(result)||jsonb_build_object('active_key_count',active);
END $$;

-- Cancellation reopens issuance; revoked or expired keys stay that way.
CREATE FUNCTION public.cancel_app_release_retirement(p_actor_id uuid,p_project_id uuid,p_app_id uuid,p_release_id uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE result public.app_release_lifecycle;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id
    WHERE p.id=p_project_id AND o.owner_user_id=p_actor_id FOR SHARE OF p,o) THEN
    RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  PERFORM 1 FROM public.app_release_lifecycle WHERE project_id=p_project_id AND app_id=p_app_id AND app_release_id=p_release_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'App release not found' USING ERRCODE='P0002'; END IF;
  -- A due retirement completes (and commits) instead of being cancelled.
  result:=public.complete_due_app_release_retirement(p_release_id);
  IF result.status='retiring' THEN
    UPDATE public.app_release_lifecycle SET status='published',retire_at=NULL,retire_time_zone=NULL,retirement_started_at=NULL,
      updated_at=clock_timestamp(),updated_by=p_actor_id WHERE app_release_id=p_release_id RETURNING * INTO result;
  ELSIF result.status='published' THEN RAISE EXCEPTION 'APP_RELEASE_NOT_RETIRING' USING ERRCODE='P2030'; END IF;
  RETURN to_jsonb(result)||jsonb_build_object('active_key_count',public.app_release_active_key_count(p_release_id,clock_timestamp()));
END $$;

-- Production issuance requires a Published release and an optional future expiry.
DROP FUNCTION public.issue_app_production_key(uuid,uuid,uuid,uuid,text,text[],text,text);
CREATE FUNCTION public.issue_app_production_key(p_actor_id uuid,p_project_id uuid,p_app_id uuid,p_release_id uuid,
  p_label text,p_allowed text[],p_hash text,p_prefix text,p_expires_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE key public.app_api_keys; availability public.app_release_lifecycle;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id
    WHERE p.id=p_project_id AND o.owner_user_id=p_actor_id FOR SHARE OF p,o) THEN
    RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  PERFORM 1 FROM public.app_releases WHERE project_id=p_project_id AND app_id=p_app_id AND id=p_release_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'App release not found' USING ERRCODE='P0002'; END IF;
  SELECT * INTO availability FROM public.app_release_lifecycle WHERE app_release_id=p_release_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Release availability missing' USING ERRCODE='P2025'; END IF;
  IF availability.status='retired' THEN RAISE EXCEPTION 'APP_RELEASE_RETIRED' USING ERRCODE='P2026'; END IF;
  IF availability.status='retiring' THEN RAISE EXCEPTION 'APP_RELEASE_RETIRING' USING ERRCODE='P2027'; END IF;
  IF p_expires_at IS NOT NULL AND p_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'KEY_EXPIRY_INVALID' USING ERRCODE='P2031'; END IF;
  INSERT INTO public.app_api_keys(project_id,app_id,kind,app_release_id,label,allowed_entry_point_ids,token_hash,display_prefix,expires_at)
    VALUES(p_project_id,p_app_id,'production',p_release_id,p_label,p_allowed,p_hash,p_prefix,p_expires_at) RETURNING * INTO key;
  RETURN to_jsonb(key)-'token_hash';
END $$;

-- Rotation would hand out a fresh credential, so it is limited to Published releases
-- and unexpired keys. Revoking the last active key of a retiring release completes it.
CREATE OR REPLACE FUNCTION public.change_app_key(p_actor_id uuid,p_project_id uuid,p_app_id uuid,p_key_id uuid,
  p_action text,p_hash text,p_prefix text) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE key public.app_api_keys; release_id uuid; availability public.app_release_lifecycle;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id
    WHERE p.id=p_project_id AND o.owner_user_id=p_actor_id FOR SHARE OF p,o) THEN
    RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  -- A key's release target is immutable, so it can be read before taking locks.
  SELECT app_release_id INTO release_id FROM public.app_api_keys WHERE project_id=p_project_id AND app_id=p_app_id AND id=p_key_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Key not found' USING ERRCODE='P0002'; END IF;
  IF release_id IS NOT NULL THEN
    SELECT * INTO availability FROM public.app_release_lifecycle WHERE app_release_id=release_id FOR UPDATE;
  END IF;
  SELECT * INTO key FROM public.app_api_keys WHERE project_id=p_project_id AND app_id=p_app_id AND id=p_key_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Key not found' USING ERRCODE='P0002'; END IF;
  IF p_action='rotate' THEN
    IF key.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'KEY_REVOKED' USING ERRCODE='P2023'; END IF;
    IF key.expires_at <= clock_timestamp() THEN RAISE EXCEPTION 'KEY_EXPIRED' USING ERRCODE='P2032'; END IF;
    IF availability.status='retired' THEN RAISE EXCEPTION 'APP_RELEASE_RETIRED' USING ERRCODE='P2026'; END IF;
    IF availability.status='retiring' THEN RAISE EXCEPTION 'APP_RELEASE_RETIRING' USING ERRCODE='P2027'; END IF;
    UPDATE public.app_api_keys SET token_hash=p_hash,display_prefix=p_prefix,generation=generation+1,updated_at=now()
      WHERE id=p_key_id RETURNING * INTO key;
  ELSIF p_action='revoke' THEN
    UPDATE public.app_api_keys SET revoked_at=COALESCE(revoked_at,now()),updated_at=now() WHERE id=p_key_id RETURNING * INTO key;
    IF availability.status='retiring' THEN PERFORM public.complete_due_app_release_retirement(release_id); END IF;
  ELSE RAISE EXCEPTION 'Invalid key operation' USING ERRCODE='22023'; END IF;
  RETURN to_jsonb(key)-'token_hash';
END $$;

-- Keep runtime claim/interrupt semantics; enforce the retirement deadline and key
-- expiry under the same locks so neither can race with authorization.
CREATE OR REPLACE FUNCTION public.claim_app_run(p_actor_id uuid,p_principal text,p_key_id uuid,p_key_hash text,
  p_project_id uuid,p_app_id uuid,p_app_release_id uuid,p_revision bigint,p_entry_point text,
  p_kind text,p_resource_release_id uuid,p_profile text,p_hash text,p_thread_id text,p_resume_run_id uuid,p_interrupt_id uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE availability public.app_release_lifecycle; app public.apps; released public.app_releases; key public.app_api_keys;
  context public.app_runtime_contexts; point jsonb; pending jsonb; run_id uuid:=gen_random_uuid();
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id
    WHERE p.id=p_project_id AND o.owner_user_id=p_actor_id FOR SHARE OF p,o) THEN
    RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  SELECT * INTO app FROM public.apps WHERE id=p_app_id AND project_id=p_project_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  IF p_app_release_id IS NULL THEN
    IF app.composition_revision<>p_revision THEN RAISE EXCEPTION 'PREVIEW_COMPOSITION_CHANGED' USING ERRCODE='P2020'; END IF;
    SELECT value INTO point FROM jsonb_array_elements(app.composition_json->'entry_points') WHERE value->>'id'=p_entry_point;
  ELSE
    SELECT * INTO released FROM public.app_releases WHERE id=p_app_release_id AND app_id=p_app_id AND project_id=p_project_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'App release not found' USING ERRCODE='P0002'; END IF;
    SELECT * INTO availability FROM public.app_release_lifecycle WHERE app_release_id=p_app_release_id FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Release availability missing' USING ERRCODE='P2025'; END IF;
    IF availability.status='retired' OR (availability.status='retiring' AND availability.retire_at <= clock_timestamp()) THEN
      RAISE EXCEPTION 'APP_RELEASE_RETIRED' USING ERRCODE='P2024'; END IF;
    IF released.content_hash<>p_hash OR released.source_composition_revision<>p_revision THEN RAISE EXCEPTION 'Invalid manifest' USING ERRCODE='P2010'; END IF;
    SELECT value INTO point FROM jsonb_array_elements(released.manifest_json->'entry_points') WHERE value->>'id'=p_entry_point;
  END IF;
  IF point IS NULL OR point->>'kind' IS DISTINCT FROM p_kind OR point->>'release_id' IS DISTINCT FROM p_resource_release_id::text THEN
    RAISE EXCEPTION 'Invalid target' USING ERRCODE='P2010'; END IF;
  IF p_key_id IS NULL THEN
    IF p_principal IS DISTINCT FROM 'user:'||p_actor_id::text THEN RAISE EXCEPTION 'Invalid principal' USING ERRCODE='P2021'; END IF;
  ELSE
    SELECT * INTO key FROM public.app_api_keys WHERE id=p_key_id FOR SHARE;
    IF NOT FOUND OR key.token_hash IS DISTINCT FROM p_key_hash OR key.revoked_at IS NOT NULL
      OR key.expires_at <= clock_timestamp() OR p_principal IS DISTINCT FROM 'api_key:'||key.id::text THEN
      RAISE EXCEPTION 'Invalid key' USING ERRCODE='P2021'; END IF;
    IF key.project_id<>p_project_id OR key.app_id<>p_app_id OR key.app_release_id IS DISTINCT FROM p_app_release_id THEN
      RAISE EXCEPTION 'Key target mismatch' USING ERRCODE='P2022'; END IF;
    IF p_app_release_id IS NOT NULL AND NOT p_entry_point=ANY(key.allowed_entry_point_ids) THEN
      RAISE EXCEPTION 'Entry point forbidden' USING ERRCODE='P2022'; END IF;
  END IF;
  IF p_resume_run_id IS NULL AND p_interrupt_id IS NULL THEN
    INSERT INTO public.app_runtime_contexts(actor_id,principal,project_id,app_id,api_key_id,client_thread_id,mode,
      app_release_id,composition_revision,entry_point_id,resource_kind,skill_release_id,agent_release_id,model_profile,configuration_hash)
    VALUES(p_actor_id,p_principal,p_project_id,p_app_id,p_key_id,p_thread_id,CASE WHEN p_app_release_id IS NULL THEN 'preview' ELSE 'release' END,
      p_app_release_id,p_revision,p_entry_point,p_kind,CASE WHEN p_kind='skill' THEN p_resource_release_id END,
      CASE WHEN p_kind='agent' THEN p_resource_release_id END,p_profile,p_hash)
    ON CONFLICT(principal,project_id,client_thread_id) DO NOTHING;
  END IF;
  SELECT * INTO context FROM public.app_runtime_contexts
    WHERE principal=p_principal AND project_id=p_project_id AND client_thread_id=p_thread_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Interrupt not pending' USING ERRCODE='P2012'; END IF;
  IF context.app_id<>p_app_id OR context.app_release_id IS DISTINCT FROM p_app_release_id
    OR context.entry_point_id<>p_entry_point OR context.model_profile<>p_profile THEN
    RAISE EXCEPTION 'Runtime target mismatch' USING ERRCODE='P2010'; END IF;
  IF p_app_release_id IS NULL AND context.composition_revision<>p_revision THEN
    RAISE EXCEPTION 'PREVIEW_COMPOSITION_CHANGED' USING ERRCODE='P2020'; END IF;
  IF context.configuration_hash<>p_hash OR context.resource_kind<>p_kind
    OR COALESCE(context.skill_release_id,context.agent_release_id)<>p_resource_release_id THEN
    RAISE EXCEPTION 'Runtime target mismatch' USING ERRCODE='P2010'; END IF;
  IF context.active_run_id IS NOT NULL THEN RAISE EXCEPTION 'Run in progress' USING ERRCODE='P2011'; END IF;
  IF p_resume_run_id IS NOT NULL OR p_interrupt_id IS NOT NULL OR context.pending_interrupt_id IS NOT NULL THEN
    IF p_resume_run_id IS DISTINCT FROM context.pending_run_id OR p_interrupt_id IS DISTINCT FROM context.pending_interrupt_id
      OR context.pending_interrupt_id IS NULL THEN RAISE EXCEPTION 'Interrupt not pending' USING ERRCODE='P2012'; END IF;
    pending:=context.pending_interrupt;
  END IF;
  UPDATE public.app_runtime_contexts SET active_run_id=run_id,pending_run_id=NULL,pending_interrupt_id=NULL,pending_interrupt=NULL WHERE id=context.id;
  RETURN jsonb_build_object('id',context.id,'runId',run_id,'threadId','app-context:'||context.id,'interrupt',pending);
END $$;

REVOKE ALL ON FUNCTION public.protect_retired_app_release(),
  public.app_release_active_key_count(uuid,timestamptz),
  public.complete_due_app_release_retirement(uuid),
  public.complete_app_release_retirements(),
  public.read_app_release_lifecycle(uuid,uuid,uuid,uuid),
  public.retire_app_release(uuid,uuid,uuid,uuid,timestamptz,text),
  public.cancel_app_release_retirement(uuid,uuid,uuid,uuid),
  public.issue_app_production_key(uuid,uuid,uuid,uuid,text,text[],text,text,timestamptz)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.app_release_active_key_count(uuid,timestamptz),
  public.complete_due_app_release_retirement(uuid),
  public.complete_app_release_retirements(),
  public.read_app_release_lifecycle(uuid,uuid,uuid,uuid),
  public.retire_app_release(uuid,uuid,uuid,uuid,timestamptz,text),
  public.cancel_app_release_retirement(uuid,uuid,uuid,uuid),
  public.issue_app_production_key(uuid,uuid,uuid,uuid,text,text[],text,text,timestamptz)
  TO service_role;

-- Deadline enforcement is immediate in run claims; this job revokes remaining keys
-- and records completion within a minute of the deadline or last key expiry.
SELECT cron.schedule('complete-app-release-retirements', '* * * * *', 'SELECT public.complete_app_release_retirements()');

COMMIT;

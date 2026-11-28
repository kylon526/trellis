CREATE TABLE public.app_release_lifecycle (
  project_id uuid NOT NULL, app_id uuid NOT NULL, app_release_id uuid PRIMARY KEY,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','deprecated','retired')),
  sunset_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid NOT NULL,
  FOREIGN KEY(project_id,app_id,app_release_id) REFERENCES public.app_releases(project_id,app_id,id) ON DELETE CASCADE
);
ALTER TABLE public.app_release_lifecycle ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_release_lifecycle FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_release_lifecycle FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.app_release_lifecycle TO authenticated;
GRANT ALL ON public.app_release_lifecycle TO service_role;
CREATE POLICY owner_read ON public.app_release_lifecycle FOR SELECT TO authenticated USING(public.current_user_owns_project(project_id));
INSERT INTO public.app_release_lifecycle(project_id,app_id,app_release_id,updated_by)
  SELECT project_id,app_id,id,created_by FROM public.app_releases;
CREATE FUNCTION public.initialize_app_release_lifecycle() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  INSERT INTO public.app_release_lifecycle(project_id,app_id,app_release_id,updated_by) VALUES(NEW.project_id,NEW.app_id,NEW.id,NEW.created_by);
  RETURN NEW;
END $$;
CREATE TRIGGER initialize_app_release_lifecycle AFTER INSERT ON public.app_releases FOR EACH ROW EXECUTE FUNCTION public.initialize_app_release_lifecycle();
CREATE FUNCTION public.update_app_release_lifecycle(p_actor_id uuid,p_project_id uuid,p_app_id uuid,p_release_id uuid,p_status text,p_sunset_at timestamptz)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE result public.app_release_lifecycle;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id
    WHERE p.id=p_project_id AND o.owner_user_id=p_actor_id FOR SHARE OF p,o) THEN
    RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  UPDATE public.app_release_lifecycle SET status=p_status,sunset_at=p_sunset_at,updated_at=clock_timestamp(),updated_by=p_actor_id
    WHERE project_id=p_project_id AND app_id=p_app_id AND app_release_id=p_release_id RETURNING * INTO result;
  IF NOT FOUND THEN RAISE EXCEPTION 'App release not found' USING ERRCODE='P0002'; END IF;
  RETURN to_jsonb(result);
END $$;
REVOKE ALL ON FUNCTION public.initialize_app_release_lifecycle(),public.update_app_release_lifecycle(uuid,uuid,uuid,uuid,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.initialize_app_release_lifecycle(),public.update_app_release_lifecycle(uuid,uuid,uuid,uuid,text,timestamptz) TO service_role;

-- Keep runtime claim/interrupt semantics; add availability under a shared row
-- lock so retirement cannot race between HTTP authorization and the run claim.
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
    IF availability.status='retired' OR availability.sunset_at <= clock_timestamp() THEN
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
      OR p_principal IS DISTINCT FROM 'api_key:'||key.id::text THEN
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

-- Frozen App records precede the publication API so execution can depend on a
-- stable manifest contract. Author sessions can inspect but cannot insert them.
CREATE TABLE public.app_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL, app_id uuid NOT NULL,
  version bigint NOT NULL CHECK(version>0),
  source_composition_revision bigint NOT NULL CHECK(source_composition_revision>0),
  manifest_schema_version integer NOT NULL CHECK(manifest_schema_version=1),
  manifest_json jsonb NOT NULL CHECK(jsonb_typeof(manifest_json)='object'),
  content_hash text NOT NULL CHECK(content_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL,
  changelog text NOT NULL DEFAULT '', release_notes text NOT NULL DEFAULT '',
  UNIQUE(app_id,version), UNIQUE(project_id,id), UNIQUE(project_id,app_id,id),
  FOREIGN KEY(project_id,app_id) REFERENCES public.apps(project_id,id) ON DELETE RESTRICT
);
CREATE TABLE public.app_release_agents (
  project_id uuid NOT NULL, app_release_id uuid NOT NULL, agent_release_id uuid NOT NULL,
  PRIMARY KEY(app_release_id,agent_release_id),
  FOREIGN KEY(project_id,app_release_id) REFERENCES public.app_releases(project_id,id) ON DELETE CASCADE,
  FOREIGN KEY(project_id,agent_release_id) REFERENCES public.agent_releases(project_id,id) ON DELETE RESTRICT
);
CREATE TABLE public.app_release_skills (
  project_id uuid NOT NULL, app_release_id uuid NOT NULL, skill_release_id uuid NOT NULL,
  PRIMARY KEY(app_release_id,skill_release_id),
  FOREIGN KEY(project_id,app_release_id) REFERENCES public.app_releases(project_id,id) ON DELETE CASCADE,
  FOREIGN KEY(project_id,skill_release_id) REFERENCES public.skill_releases(project_id,id) ON DELETE RESTRICT
);
CREATE TABLE public.app_release_connections (
  project_id uuid NOT NULL, app_release_id uuid NOT NULL, connection_id uuid NOT NULL,
  PRIMARY KEY(app_release_id,connection_id),
  FOREIGN KEY(project_id,app_release_id) REFERENCES public.app_releases(project_id,id) ON DELETE CASCADE,
  FOREIGN KEY(project_id,connection_id) REFERENCES public.mcp_servers(project_id,id) ON DELETE RESTRICT
);
ALTER TABLE public.app_api_keys ADD FOREIGN KEY(project_id,app_id,app_release_id)
  REFERENCES public.app_releases(project_id,app_id,id) ON DELETE RESTRICT;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['app_releases','app_release_agents','app_release_skills','app_release_connections'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated',t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role',t);
    EXECUTE format('CREATE POLICY owner_read ON public.%I FOR SELECT TO authenticated USING(public.current_user_owns_project(project_id))',t);
    EXECUTE format('CREATE TRIGGER immutable_release BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.reject_release_update()',t);
  END LOOP;
END $$;
CREATE TABLE public.app_runtime_contexts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  principal text NOT NULL, project_id uuid NOT NULL, app_id uuid NOT NULL,
  api_key_id uuid REFERENCES public.app_api_keys(id) ON DELETE RESTRICT,
  client_thread_id text NOT NULL CHECK(length(client_thread_id) BETWEEN 1 AND 200),
  mode text NOT NULL CHECK(mode IN ('preview','release')), app_release_id uuid,
  composition_revision bigint NOT NULL, entry_point_id text NOT NULL,
  resource_kind text NOT NULL CHECK(resource_kind IN ('skill','agent')),
  skill_release_id uuid, agent_release_id uuid,
  model_profile text NOT NULL CHECK(model_profile IN ('default','reasoning','fast')),
  configuration_hash text NOT NULL,
  active_run_id uuid, pending_run_id uuid, pending_interrupt_id uuid, pending_interrupt jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(principal,project_id,client_thread_id),
  FOREIGN KEY(project_id,app_id) REFERENCES public.apps(project_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(project_id,app_id,app_release_id) REFERENCES public.app_releases(project_id,app_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(project_id,skill_release_id) REFERENCES public.skill_releases(project_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(project_id,agent_release_id) REFERENCES public.agent_releases(project_id,id) ON DELETE RESTRICT,
  CHECK((mode='preview' AND app_release_id IS NULL) OR (mode='release' AND app_release_id IS NOT NULL)),
  CHECK((resource_kind='skill' AND skill_release_id IS NOT NULL AND agent_release_id IS NULL)
    OR (resource_kind='agent' AND agent_release_id IS NOT NULL AND skill_release_id IS NULL)),
  CHECK((pending_interrupt_id IS NULL AND pending_run_id IS NULL AND pending_interrupt IS NULL)
    OR (pending_interrupt_id IS NOT NULL AND pending_run_id IS NOT NULL AND pending_interrupt IS NOT NULL))
);
ALTER TABLE public.app_runtime_contexts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_runtime_contexts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_runtime_contexts FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.app_runtime_contexts TO service_role;
CREATE TRIGGER protect_app_runtime_context_binding BEFORE UPDATE ON public.app_runtime_contexts
FOR EACH ROW EXECUTE FUNCTION public.protect_runtime_context_binding();
CREATE FUNCTION public.claim_app_run(p_actor_id uuid,p_principal text,p_key_id uuid,p_key_hash text,
  p_project_id uuid,p_app_id uuid,p_app_release_id uuid,p_revision bigint,p_entry_point text,
  p_kind text,p_resource_release_id uuid,p_profile text,p_hash text,p_thread_id text,p_resume_run_id uuid,p_interrupt_id uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE app public.apps; released public.app_releases; key public.app_api_keys;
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
REVOKE ALL ON FUNCTION public.claim_app_run(uuid,text,uuid,text,uuid,uuid,uuid,bigint,text,text,uuid,text,text,text,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_app_run(uuid,text,uuid,text,uuid,uuid,uuid,bigint,text,text,uuid,text,text,text,uuid,uuid) TO service_role;

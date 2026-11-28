-- Session-only exact-release execution. Raw credentials/header values never
-- enter contexts. Every resume uses the server's pending interrupt identity.
CREATE TABLE public.runtime_contexts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE RESTRICT,
  client_thread_id text NOT NULL CHECK(length(client_thread_id) BETWEEN 1 AND 200),
  resource_kind text NOT NULL CHECK(resource_kind IN ('skill','agent')),
  skill_release_id uuid,
  agent_release_id uuid,
  model_profile text NOT NULL CHECK(model_profile IN ('default','reasoning','fast')),
  configuration_hash text NOT NULL,
  active_run_id uuid,
  pending_run_id uuid,
  pending_interrupt_id uuid,
  pending_interrupt jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(actor_id,project_id,client_thread_id),
  FOREIGN KEY(project_id,skill_release_id) REFERENCES public.skill_releases(project_id,id) ON DELETE RESTRICT,
  FOREIGN KEY(project_id,agent_release_id) REFERENCES public.agent_releases(project_id,id) ON DELETE RESTRICT,
  CHECK((resource_kind = 'skill' AND skill_release_id IS NOT NULL AND agent_release_id IS NULL)
    OR (resource_kind = 'agent' AND agent_release_id IS NOT NULL AND skill_release_id IS NULL)),
  CHECK((pending_interrupt_id IS NULL AND pending_run_id IS NULL AND pending_interrupt IS NULL)
    OR (pending_interrupt_id IS NOT NULL AND pending_run_id IS NOT NULL AND pending_interrupt IS NOT NULL))
);
ALTER TABLE public.runtime_contexts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.runtime_contexts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.runtime_contexts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.runtime_contexts TO service_role;

CREATE FUNCTION public.protect_runtime_context_binding() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (to_jsonb(NEW) - ARRAY['active_run_id','pending_run_id','pending_interrupt_id','pending_interrupt'])
    IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['active_run_id','pending_run_id','pending_interrupt_id','pending_interrupt']) THEN
    RAISE EXCEPTION 'Runtime context binding is immutable' USING ERRCODE = 'P2004';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_runtime_context_binding BEFORE UPDATE ON public.runtime_contexts
FOR EACH ROW EXECUTE FUNCTION public.protect_runtime_context_binding();

CREATE FUNCTION public.claim_resource_release_run(
  p_actor_id uuid, p_project_id uuid, p_thread_id text, p_kind text, p_release_id uuid,
  p_profile text, p_hash text, p_resume_run_id uuid, p_interrupt_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE context public.runtime_contexts; pending jsonb; run_id uuid := gen_random_uuid();
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id
    WHERE p.id=p_project_id AND o.owner_id=p_actor_id) THEN
    RAISE EXCEPTION 'Resource not found' USING ERRCODE='P0002';
  END IF;
  IF p_resume_run_id IS NULL AND p_interrupt_id IS NULL THEN
    INSERT INTO public.runtime_contexts(actor_id,project_id,client_thread_id,resource_kind,skill_release_id,agent_release_id,model_profile,configuration_hash)
    VALUES(p_actor_id,p_project_id,p_thread_id,p_kind,CASE WHEN p_kind='skill' THEN p_release_id END,
      CASE WHEN p_kind='agent' THEN p_release_id END,p_profile,p_hash)
    ON CONFLICT(actor_id,project_id,client_thread_id) DO NOTHING;
  END IF;
  SELECT * INTO context FROM public.runtime_contexts
    WHERE actor_id=p_actor_id AND project_id=p_project_id AND client_thread_id=p_thread_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Interrupt not pending' USING ERRCODE='P2012'; END IF;
  IF context.resource_kind <> p_kind OR COALESCE(context.skill_release_id,context.agent_release_id) <> p_release_id
    OR context.model_profile <> p_profile OR context.configuration_hash <> p_hash THEN
    RAISE EXCEPTION 'Runtime target mismatch' USING ERRCODE='P2010';
  END IF;
  IF context.active_run_id IS NOT NULL THEN RAISE EXCEPTION 'Run already in progress' USING ERRCODE='P2011'; END IF;
  IF p_resume_run_id IS NOT NULL OR p_interrupt_id IS NOT NULL OR context.pending_interrupt_id IS NOT NULL THEN
    IF p_resume_run_id IS DISTINCT FROM context.pending_run_id OR p_interrupt_id IS DISTINCT FROM context.pending_interrupt_id
      OR context.pending_interrupt_id IS NULL THEN
      RAISE EXCEPTION 'Interrupt not pending' USING ERRCODE='P2012';
    END IF;
    pending := context.pending_interrupt;
  END IF;
  UPDATE public.runtime_contexts SET active_run_id=run_id,pending_run_id=NULL,pending_interrupt_id=NULL,pending_interrupt=NULL
    WHERE id=context.id;
  RETURN jsonb_build_object('id',context.id,'runId',run_id,'threadId','release-context:' || context.id,'interrupt',pending);
END $$;
REVOKE ALL ON FUNCTION public.claim_resource_release_run(uuid,uuid,text,text,uuid,text,text,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_resource_release_run(uuid,uuid,text,text,uuid,text,text,uuid,uuid) TO service_role;

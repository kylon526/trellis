ALTER TABLE public.skills ADD COLUMN draft_revision bigint NOT NULL DEFAULT 1;
ALTER TABLE public.skills ADD COLUMN next_release_version bigint NOT NULL DEFAULT 1;
ALTER TABLE public.skills ADD CONSTRAINT skills_project_identity UNIQUE (project_id, id);

CREATE FUNCTION public.track_resource_draft_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.draft_revision := 1;
    NEW.next_release_version := 1;
  ELSE
    NEW.draft_revision := OLD.draft_revision + CASE WHEN
      (to_jsonb(NEW) - ARRAY['draft_revision','next_release_version','created_at','updated_at','compiled_manifest'])
      IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['draft_revision','next_release_version','created_at','updated_at','compiled_manifest'])
      THEN 1 ELSE 0 END;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.track_resource_draft_revision() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.track_resource_draft_revision() TO service_role;
CREATE TRIGGER track_skill_draft_revision BEFORE INSERT OR UPDATE ON public.skills
FOR EACH ROW EXECUTE FUNCTION public.track_resource_draft_revision();
REVOKE UPDATE ON public.skills FROM authenticated;
GRANT UPDATE (name, description, tags, model, mcp_servers, system_prompt, state_schema, persistence,
  interrupts, orchestration, compiled_manifest, custom_types, updated_at) ON public.skills TO authenticated;

CREATE TABLE public.skill_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL,
  skill_id uuid NOT NULL,
  version bigint NOT NULL CHECK (version > 0),
  source_revision bigint NOT NULL CHECK (source_revision > 0),
  snapshot_schema_version integer NOT NULL CHECK (snapshot_schema_version = 1),
  compiler_contract_version integer NOT NULL CHECK (compiler_contract_version = 1),
  source_json jsonb NOT NULL CHECK (jsonb_typeof(source_json) = 'object'),
  execution_manifest_json jsonb NOT NULL CHECK (jsonb_typeof(execution_manifest_json) = 'object'),
  content_hash text NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  changelog text NOT NULL DEFAULT '',
  release_notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  UNIQUE (skill_id, version),
  UNIQUE (project_id, id),
  UNIQUE (project_id, skill_id, id),
  FOREIGN KEY (project_id, skill_id) REFERENCES public.skills(project_id, id) ON DELETE RESTRICT
);
CREATE TABLE public.skill_release_connections (
  project_id uuid NOT NULL,
  skill_release_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  PRIMARY KEY (skill_release_id, connection_id),
  FOREIGN KEY (project_id, skill_release_id) REFERENCES public.skill_releases(project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, connection_id) REFERENCES public.mcp_servers(project_id, id) ON DELETE RESTRICT
);
CREATE INDEX skill_release_connections_connection ON public.skill_release_connections(project_id, connection_id);

CREATE FUNCTION public.reject_release_update() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN RAISE EXCEPTION USING ERRCODE = 'P2004', MESSAGE = 'Released configuration and metadata are immutable'; END;
$$;
REVOKE ALL ON FUNCTION public.reject_release_update() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reject_release_update() TO service_role;
CREATE TRIGGER immutable_skill_release BEFORE UPDATE ON public.skill_releases
FOR EACH ROW EXECUTE FUNCTION public.reject_release_update();
CREATE TRIGGER immutable_skill_release_connection BEFORE UPDATE ON public.skill_release_connections
FOR EACH ROW EXECUTE FUNCTION public.reject_release_update();

ALTER TABLE public.skill_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_releases FORCE ROW LEVEL SECURITY;
ALTER TABLE public.skill_release_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skill_release_connections FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.skill_releases, public.skill_release_connections FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.skill_releases, public.skill_release_connections TO authenticated;
GRANT ALL ON public.skill_releases, public.skill_release_connections TO service_role;
CREATE POLICY skill_releases_owner_read ON public.skill_releases FOR SELECT TO authenticated
  USING (public.current_user_owns_project(project_id));
CREATE POLICY skill_release_connections_owner_read ON public.skill_release_connections FOR SELECT TO authenticated
  USING (public.current_user_owns_project(project_id));

-- Only the application server can supply prepared executable artifacts. It passes
-- the authenticated actor; ownership is checked again inside the transaction.
CREATE FUNCTION public.create_skill_release(p_project_id uuid, p_skill_id uuid, p_actor_id uuid,
  p_expected_revision bigint, p_source jsonb, p_manifest jsonb, p_hash text,
  p_connection_ids uuid[], p_changelog text, p_release_notes text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE parent public.skills; result public.skill_releases;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id = p.organization_id
    WHERE p.id = p_project_id AND o.owner_user_id = p_actor_id FOR SHARE OF p, o)
  THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Project is not accessible'; END IF;
  SELECT * INTO parent FROM public.skills WHERE id = p_skill_id AND project_id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Skill not found'; END IF;
  IF parent.draft_revision <> p_expected_revision THEN
    RAISE EXCEPTION USING ERRCODE = 'P2005', MESSAGE = 'SOURCE_REVISION_CHANGED';
  END IF;
  IF p_source->>'id' IS DISTINCT FROM parent.id::text OR p_source->>'project_id' IS DISTINCT FROM p_project_id::text
    OR p_manifest->'metadata'->>'skill_id' IS DISTINCT FROM parent.id::text
    OR p_manifest->>'snapshot_schema_version' IS DISTINCT FROM '1'
    OR p_manifest->>'compiler_contract_version' IS DISTINCT FROM '1'
  THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Release target does not match its source'; END IF;
  IF jsonb_typeof(p_manifest->'connection_definitions') IS DISTINCT FROM 'object'
    OR (SELECT COALESCE(array_agg(id ORDER BY id), '{}'::uuid[])
      FROM (SELECT key::uuid id FROM jsonb_object_keys(p_manifest->'connection_definitions') AS definitions(key)) actual)
    IS DISTINCT FROM (SELECT COALESCE(array_agg(id ORDER BY id), '{}'::uuid[])
      FROM (SELECT DISTINCT unnest(p_connection_ids) id) requested)
  THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Release connection references do not match its snapshot'; END IF;
  INSERT INTO public.skill_releases(project_id, skill_id, version, source_revision, snapshot_schema_version,
    compiler_contract_version, source_json, execution_manifest_json, content_hash, created_by, changelog, release_notes)
  VALUES (p_project_id, p_skill_id, parent.next_release_version, parent.draft_revision, 1, 1,
    p_source, p_manifest, p_hash, p_actor_id, p_changelog, p_release_notes) RETURNING * INTO result;
  INSERT INTO public.skill_release_connections(project_id, skill_release_id, connection_id)
    SELECT p_project_id, result.id, id FROM (SELECT DISTINCT unnest(p_connection_ids) id) connections;
  UPDATE public.skills SET next_release_version = next_release_version + 1 WHERE id = parent.id;
  RETURN to_jsonb(result);
END;
$$;
REVOKE ALL ON FUNCTION public.create_skill_release(uuid,uuid,uuid,bigint,jsonb,jsonb,text,uuid[],text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_skill_release(uuid,uuid,uuid,bigint,jsonb,jsonb,text,uuid[],text,text) TO service_role;

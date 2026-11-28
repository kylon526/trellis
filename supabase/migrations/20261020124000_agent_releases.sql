ALTER TABLE public.agents ADD COLUMN draft_revision bigint NOT NULL DEFAULT 1;
ALTER TABLE public.agents ADD COLUMN next_release_version bigint NOT NULL DEFAULT 1;
ALTER TABLE public.agents ADD COLUMN skill_releases jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.agents ADD CONSTRAINT agents_project_identity UNIQUE (project_id, id);

CREATE FUNCTION public.normalize_agent_working_bindings() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE binding jsonb; normalized jsonb := '[]'::jsonb; selected_id uuid; release_id uuid; seen uuid[] := '{}';
BEGIN
  IF jsonb_typeof(NEW.skill_releases) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION USING ERRCODE = 'P2002', MESSAGE = 'Skill releases must be explicit bindings';
  END IF;
  FOR binding IN SELECT value FROM jsonb_array_elements(NEW.skill_releases) LOOP
    BEGIN
      selected_id := (binding->>'skill_id')::uuid; release_id := (binding->>'skill_release_id')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION USING ERRCODE = 'P2002', MESSAGE = 'Skill release IDs must be UUIDs';
    END;
    IF selected_id IS NULL OR release_id IS NULL OR selected_id = ANY(seen) THEN
      RAISE EXCEPTION USING ERRCODE = 'P2002', MESSAGE = 'Each attached Skill must have at most one explicit release';
    END IF;
    IF NOT (selected_id::text = ANY(COALESCE(NEW.skills, '{}'::text[]))) THEN
      -- Detaching a Skill also detaches its old working pin; never advance a pin.
      IF TG_OP = 'UPDATE' AND NEW.skill_releases = OLD.skill_releases THEN CONTINUE; END IF;
      RAISE EXCEPTION USING ERRCODE = 'P2002', MESSAGE = 'Only attached Skills may have release bindings';
    END IF;
    normalized := normalized || jsonb_build_array(jsonb_build_object('skill_id', selected_id, 'skill_release_id', release_id));
    seen := array_append(seen, selected_id);
  END LOOP;
  NEW.skill_releases := normalized;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.normalize_agent_working_bindings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.normalize_agent_working_bindings() TO service_role;
CREATE TRIGGER normalize_agent_working_bindings BEFORE INSERT OR UPDATE ON public.agents
FOR EACH ROW EXECUTE FUNCTION public.normalize_agent_working_bindings();
CREATE TRIGGER track_agent_draft_revision BEFORE INSERT OR UPDATE ON public.agents
FOR EACH ROW EXECUTE FUNCTION public.track_resource_draft_revision();
REVOKE UPDATE ON public.agents FROM authenticated;
GRANT UPDATE(name,description,system_prompt,skills,tags,model,skill_releases,updated_at) ON public.agents TO authenticated;

CREATE TABLE public.agent_working_skill_bindings (
  project_id uuid NOT NULL, agent_id uuid NOT NULL, skill_id uuid NOT NULL, skill_release_id uuid NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  PRIMARY KEY(agent_id, skill_id), UNIQUE(agent_id, ordinal),
  FOREIGN KEY(project_id, agent_id) REFERENCES public.agents(project_id,id) ON DELETE CASCADE,
  FOREIGN KEY(project_id,skill_id,skill_release_id) REFERENCES public.skill_releases(project_id,skill_id,id) ON DELETE RESTRICT
);
CREATE INDEX agent_working_skill_bindings_release ON public.agent_working_skill_bindings(skill_release_id);
CREATE FUNCTION public.sync_agent_working_bindings() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.agent_working_skill_bindings WHERE agent_id = NEW.id;
  INSERT INTO public.agent_working_skill_bindings(project_id,agent_id,skill_id,skill_release_id,ordinal)
    SELECT NEW.project_id,NEW.id,(binding->>'skill_id')::uuid,(binding->>'skill_release_id')::uuid,ordinal-1
    FROM jsonb_array_elements(NEW.skill_releases) WITH ORDINALITY AS bindings(binding,ordinal);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_agent_working_bindings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_agent_working_bindings() TO service_role;
CREATE TRIGGER sync_agent_working_bindings AFTER INSERT OR UPDATE OF skill_releases,skills,project_id ON public.agents
FOR EACH ROW EXECUTE FUNCTION public.sync_agent_working_bindings();

CREATE TABLE public.agent_releases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), project_id uuid NOT NULL, agent_id uuid NOT NULL,
  version bigint NOT NULL CHECK(version > 0), source_revision bigint NOT NULL CHECK(source_revision > 0),
  snapshot_schema_version integer NOT NULL CHECK(snapshot_schema_version = 1),
  snapshot_json jsonb NOT NULL CHECK(jsonb_typeof(snapshot_json) = 'object'),
  content_hash text NOT NULL CHECK(content_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL,
  changelog text NOT NULL DEFAULT '', release_notes text NOT NULL DEFAULT '',
  UNIQUE(agent_id,version), UNIQUE(project_id,id),
  FOREIGN KEY(project_id,agent_id) REFERENCES public.agents(project_id,id) ON DELETE RESTRICT
);
CREATE TABLE public.agent_release_skills (
  project_id uuid NOT NULL, agent_release_id uuid NOT NULL, skill_id uuid NOT NULL, skill_release_id uuid NOT NULL,
  ordinal integer NOT NULL CHECK(ordinal >= 0), PRIMARY KEY(agent_release_id,skill_id), UNIQUE(agent_release_id,ordinal),
  FOREIGN KEY(project_id,agent_release_id) REFERENCES public.agent_releases(project_id,id) ON DELETE CASCADE,
  FOREIGN KEY(project_id,skill_id,skill_release_id) REFERENCES public.skill_releases(project_id,skill_id,id) ON DELETE RESTRICT
);
CREATE INDEX agent_release_skills_release ON public.agent_release_skills(project_id,skill_release_id);
CREATE TRIGGER immutable_agent_release BEFORE UPDATE ON public.agent_releases
FOR EACH ROW EXECUTE FUNCTION public.reject_release_update();
CREATE TRIGGER immutable_agent_release_skill BEFORE UPDATE ON public.agent_release_skills
FOR EACH ROW EXECUTE FUNCTION public.reject_release_update();

DO $$ DECLARE relation text; BEGIN
  FOREACH relation IN ARRAY ARRAY['agent_working_skill_bindings','agent_releases','agent_release_skills'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',relation);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',relation);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated',relation);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated',relation);
    EXECUTE format('GRANT ALL ON public.%I TO service_role',relation);
    EXECUTE format('CREATE POLICY owner_read ON public.%I FOR SELECT TO authenticated USING(public.current_user_owns_project(project_id))',relation);
  END LOOP;
END; $$;

CREATE FUNCTION public.create_agent_release(p_project_id uuid,p_agent_id uuid,p_actor_id uuid,
  p_expected_revision bigint,p_snapshot jsonb,p_hash text,p_changelog text,p_release_notes text)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE parent public.agents; result public.agent_releases; bindings jsonb;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id = p.organization_id
    WHERE p.id = p_project_id AND o.owner_user_id = p_actor_id FOR SHARE OF p,o)
  THEN RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Project is not accessible'; END IF;
  SELECT * INTO parent FROM public.agents WHERE id = p_agent_id AND project_id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002',MESSAGE = 'Agent not found'; END IF;
  IF parent.draft_revision <> p_expected_revision THEN RAISE EXCEPTION USING ERRCODE = 'P2005',MESSAGE = 'SOURCE_REVISION_CHANGED'; END IF;
  bindings := p_snapshot->'skill_bindings';
  IF p_snapshot->>'schema_version' IS DISTINCT FROM '1' OR p_snapshot->'source'->>'id' IS DISTINCT FROM parent.id::text
    OR p_snapshot->'source'->>'project_id' IS DISTINCT FROM p_project_id::text
    OR jsonb_typeof(bindings) IS DISTINCT FROM 'array'
  THEN RAISE EXCEPTION USING ERRCODE = '22023',MESSAGE = 'Release target does not match its source'; END IF;
  IF jsonb_array_length(bindings) <> cardinality(COALESCE(parent.skills,'{}'))
    OR (SELECT count(DISTINCT value->>'skill_id') FROM jsonb_array_elements(bindings)) <> jsonb_array_length(bindings)
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(bindings) b WHERE NOT EXISTS(
      SELECT 1 FROM public.agent_working_skill_bindings w WHERE w.agent_id = parent.id AND w.project_id = p_project_id
      AND w.skill_id = (b->>'skill_id')::uuid AND w.skill_release_id = (b->>'skill_release_id')::uuid))
  THEN RAISE EXCEPTION USING ERRCODE = '22023',MESSAGE = 'Select explicit Skill releases before publishing'; END IF;
  IF jsonb_typeof(p_snapshot->'connection_ids') IS DISTINCT FROM 'array'
    OR (SELECT COALESCE(array_agg(DISTINCT c.connection_id ORDER BY c.connection_id),'{}'::uuid[])
      FROM jsonb_array_elements(bindings) b JOIN public.skill_release_connections c
        ON c.skill_release_id = (b->>'skill_release_id')::uuid AND c.project_id = p_project_id)
    IS DISTINCT FROM (SELECT COALESCE(array_agg(id ORDER BY id),'{}'::uuid[])
      FROM (SELECT DISTINCT value::uuid id FROM jsonb_array_elements_text(p_snapshot->'connection_ids')) declared)
  THEN RAISE EXCEPTION USING ERRCODE = '22023',MESSAGE = 'Connection closure does not match pinned Skill releases'; END IF;
  INSERT INTO public.agent_releases(project_id,agent_id,version,source_revision,snapshot_schema_version,snapshot_json,content_hash,created_by,changelog,release_notes)
    VALUES(p_project_id,p_agent_id,parent.next_release_version,parent.draft_revision,1,p_snapshot,p_hash,p_actor_id,p_changelog,p_release_notes)
    RETURNING * INTO result;
  INSERT INTO public.agent_release_skills(project_id,agent_release_id,skill_id,skill_release_id,ordinal)
    SELECT p_project_id,result.id,(b->>'skill_id')::uuid,(b->>'skill_release_id')::uuid,ordinal-1
    FROM jsonb_array_elements(bindings) WITH ORDINALITY AS selected(b,ordinal);
  UPDATE public.agents SET next_release_version = next_release_version + 1 WHERE id = parent.id;
  RETURN to_jsonb(result);
END;
$$;
REVOKE ALL ON FUNCTION public.create_agent_release(uuid,uuid,uuid,bigint,jsonb,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_agent_release(uuid,uuid,uuid,bigint,jsonb,text,text,text) TO service_role;

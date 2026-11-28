-- App authoring is owner-readable and server-written. App and preview key creation
-- share a transaction; raw tokens never enter database records.
CREATE TABLE public.apps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 200),
  description text NOT NULL DEFAULT '',
  composition_revision bigint NOT NULL DEFAULT 1 CHECK(composition_revision > 0),
  composition_json jsonb NOT NULL DEFAULT '{"entry_points":[]}'::jsonb,
  next_release_version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(project_id,id)
);
CREATE TABLE public.app_working_agent_releases (
  project_id uuid NOT NULL, app_id uuid NOT NULL, agent_release_id uuid NOT NULL,
  PRIMARY KEY(app_id,agent_release_id),
  FOREIGN KEY(project_id,app_id) REFERENCES public.apps(project_id,id) ON DELETE CASCADE,
  FOREIGN KEY(project_id,agent_release_id) REFERENCES public.agent_releases(project_id,id) ON DELETE RESTRICT
);
CREATE TABLE public.app_working_skill_releases (
  project_id uuid NOT NULL, app_id uuid NOT NULL, skill_release_id uuid NOT NULL,
  PRIMARY KEY(app_id,skill_release_id),
  FOREIGN KEY(project_id,app_id) REFERENCES public.apps(project_id,id) ON DELETE CASCADE,
  FOREIGN KEY(project_id,skill_release_id) REFERENCES public.skill_releases(project_id,id) ON DELETE RESTRICT
);
CREATE TABLE public.app_working_connections (
  project_id uuid NOT NULL, app_id uuid NOT NULL, connection_id uuid NOT NULL,
  PRIMARY KEY(app_id,connection_id),
  FOREIGN KEY(project_id,app_id) REFERENCES public.apps(project_id,id) ON DELETE CASCADE,
  FOREIGN KEY(project_id,connection_id) REFERENCES public.mcp_servers(project_id,id) ON DELETE RESTRICT
);
CREATE TABLE public.app_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL, app_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('preview','production')),
  app_release_id uuid,
  token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[0-9a-f]{64}$'),
  display_prefix text NOT NULL,
  label text NOT NULL DEFAULT '',
  allowed_entry_point_ids text[] NOT NULL DEFAULT '{}',
  generation bigint NOT NULL DEFAULT 1 CHECK(generation > 0),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(project_id,app_id) REFERENCES public.apps(project_id,id) ON DELETE CASCADE,
  CHECK((kind='preview' AND app_release_id IS NULL) OR (kind='production' AND app_release_id IS NOT NULL)),
  UNIQUE(project_id,app_id,id)
);
CREATE INDEX app_api_keys_app ON public.app_api_keys(project_id,app_id);
CREATE FUNCTION public.protect_app_key_target() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF (to_jsonb(NEW) - ARRAY['token_hash','display_prefix','generation','revoked_at','updated_at'])
    IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['token_hash','display_prefix','generation','revoked_at','updated_at']) THEN
    RAISE EXCEPTION 'Key target and grants are immutable; issue a new key instead' USING ERRCODE='P2004';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_app_key_target BEFORE UPDATE ON public.app_api_keys
FOR EACH ROW EXECUTE FUNCTION public.protect_app_key_target();
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['apps','app_working_agent_releases','app_working_skill_releases','app_working_connections','app_api_keys'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role',t);
    IF t <> 'app_api_keys' THEN
      EXECUTE format('GRANT SELECT ON public.%I TO authenticated',t);
      EXECUTE format('CREATE POLICY owner_read ON public.%I FOR SELECT TO authenticated USING(public.current_user_owns_project(project_id))',t);
    END IF;
  END LOOP;
END $$;
CREATE FUNCTION public.create_app(p_actor_id uuid,p_project_id uuid,p_name text,p_description text,p_token_hash text,p_prefix text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE result public.apps;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id
    WHERE p.id=p_project_id AND o.owner_user_id=p_actor_id FOR SHARE OF p,o) THEN
    RAISE EXCEPTION 'App not found' USING ERRCODE='P0002';
  END IF;
  INSERT INTO public.apps(project_id,name,description) VALUES(p_project_id,p_name,p_description) RETURNING * INTO result;
  INSERT INTO public.app_api_keys(project_id,app_id,kind,token_hash,display_prefix,label)
    VALUES(p_project_id,result.id,'preview',p_token_hash,p_prefix,'App preview');
  RETURN to_jsonb(result);
END $$;
CREATE FUNCTION public.save_app_composition(p_actor_id uuid,p_project_id uuid,p_app_id uuid,p_expected_revision bigint,
  p_name text,p_description text,p_composition jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE parent public.apps; point jsonb;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id
    WHERE p.id=p_project_id AND o.owner_user_id=p_actor_id FOR SHARE OF p,o) THEN
    RAISE EXCEPTION 'App not found' USING ERRCODE='P0002';
  END IF;
  SELECT * INTO parent FROM public.apps WHERE project_id=p_project_id AND id=p_app_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  IF parent.composition_revision <> p_expected_revision THEN RAISE EXCEPTION 'SOURCE_REVISION_CHANGED' USING ERRCODE='P2005'; END IF;
  IF jsonb_typeof(p_composition->'entry_points') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid composition' USING ERRCODE='22023'; END IF;
  DELETE FROM public.app_working_connections WHERE app_id=p_app_id;
  DELETE FROM public.app_working_skill_releases WHERE app_id=p_app_id;
  DELETE FROM public.app_working_agent_releases WHERE app_id=p_app_id;
  FOR point IN SELECT value FROM jsonb_array_elements(p_composition->'entry_points') LOOP
    IF point->>'kind'='agent' THEN
      INSERT INTO public.app_working_agent_releases VALUES(p_project_id,p_app_id,(point->>'release_id')::uuid) ON CONFLICT DO NOTHING;
    ELSIF point->>'kind'='skill' THEN
      INSERT INTO public.app_working_skill_releases VALUES(p_project_id,p_app_id,(point->>'release_id')::uuid) ON CONFLICT DO NOTHING;
    ELSE RAISE EXCEPTION 'Invalid entry point kind' USING ERRCODE='22023'; END IF;
  END LOOP;
  INSERT INTO public.app_working_skill_releases
    SELECT p_project_id,p_app_id,d.skill_release_id FROM public.agent_release_skills d
      JOIN public.app_working_agent_releases a ON a.agent_release_id=d.agent_release_id
    WHERE a.app_id=p_app_id AND d.project_id=p_project_id ON CONFLICT DO NOTHING;
  INSERT INTO public.app_working_connections
    SELECT p_project_id,p_app_id,d.connection_id FROM public.skill_release_connections d
      JOIN public.app_working_skill_releases s ON s.skill_release_id=d.skill_release_id
    WHERE s.app_id=p_app_id AND d.project_id=p_project_id ON CONFLICT DO NOTHING;
  UPDATE public.apps SET name=p_name,description=p_description,composition_json=p_composition,
    composition_revision=composition_revision + CASE WHEN composition_json IS DISTINCT FROM p_composition THEN 1 ELSE 0 END,
    updated_at=now() WHERE id=p_app_id RETURNING * INTO parent;
  RETURN to_jsonb(parent);
END $$;
REVOKE ALL ON FUNCTION public.create_app(uuid,uuid,text,text,text,text),public.save_app_composition(uuid,uuid,uuid,bigint,text,text,jsonb),public.protect_app_key_target() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_app(uuid,uuid,text,text,text,text),public.save_app_composition(uuid,uuid,uuid,bigint,text,text,jsonb),public.protect_app_key_target() TO service_role;

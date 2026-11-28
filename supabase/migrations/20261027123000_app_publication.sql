CREATE FUNCTION public.create_app_release(p_actor_id uuid,p_project_id uuid,p_app_id uuid,p_expected_revision bigint,
  p_manifest jsonb,p_hash text,p_changelog text,p_release_notes text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE parent public.apps; result public.app_releases; expected_agents jsonb; expected_skills jsonb; expected_connections jsonb;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id
    WHERE p.id=p_project_id AND o.owner_user_id=p_actor_id FOR SHARE OF p,o) THEN
    RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  SELECT * INTO parent FROM public.apps WHERE project_id=p_project_id AND id=p_app_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  IF parent.composition_revision<>p_expected_revision THEN RAISE EXCEPTION 'SOURCE_REVISION_CHANGED' USING ERRCODE='P2005'; END IF;
  SELECT COALESCE(jsonb_agg(agent_release_id::text ORDER BY agent_release_id::text),'[]') INTO expected_agents FROM public.app_working_agent_releases WHERE app_id=p_app_id;
  SELECT COALESCE(jsonb_agg(skill_release_id::text ORDER BY skill_release_id::text),'[]') INTO expected_skills FROM public.app_working_skill_releases WHERE app_id=p_app_id;
  SELECT COALESCE(jsonb_agg(connection_id::text ORDER BY connection_id::text),'[]') INTO expected_connections FROM public.app_working_connections WHERE app_id=p_app_id;
  IF p_manifest->>'schema_version' IS DISTINCT FROM '1'
    OR p_manifest->>'project_id' IS DISTINCT FROM p_project_id::text OR p_manifest->>'app_id' IS DISTINCT FROM p_app_id::text
    OR p_manifest->>'source_composition_revision' IS DISTINCT FROM parent.composition_revision::text
    OR p_manifest->'entry_points' IS DISTINCT FROM parent.composition_json->'entry_points'
    OR p_manifest->'dependencies'->'agent_release_ids' IS DISTINCT FROM expected_agents
    OR p_manifest->'dependencies'->'skill_release_ids' IS DISTINCT FROM expected_skills
    OR p_manifest->'dependencies'->'connection_ids' IS DISTINCT FROM expected_connections
    OR jsonb_array_length(p_manifest->'entry_points')=0
  THEN RAISE EXCEPTION 'Invalid frozen App manifest' USING ERRCODE='22023'; END IF;
  INSERT INTO public.app_releases(project_id,app_id,version,source_composition_revision,manifest_schema_version,manifest_json,content_hash,created_by,changelog,release_notes)
    VALUES(p_project_id,p_app_id,parent.next_release_version,parent.composition_revision,1,p_manifest,p_hash,p_actor_id,p_changelog,p_release_notes) RETURNING * INTO result;
  INSERT INTO public.app_release_agents SELECT project_id,result.id,agent_release_id FROM public.app_working_agent_releases WHERE app_id=p_app_id;
  INSERT INTO public.app_release_skills SELECT project_id,result.id,skill_release_id FROM public.app_working_skill_releases WHERE app_id=p_app_id;
  INSERT INTO public.app_release_connections SELECT project_id,result.id,connection_id FROM public.app_working_connections WHERE app_id=p_app_id;
  UPDATE public.apps SET next_release_version=next_release_version+1 WHERE id=p_app_id;
  RETURN to_jsonb(result);
END $$;
CREATE FUNCTION public.validate_app_key_grants() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE manifest jsonb; entry text;
BEGIN
  IF NEW.kind='preview' THEN
    IF cardinality(NEW.allowed_entry_point_ids)<>0 THEN RAISE EXCEPTION 'Preview keys have no production grants' USING ERRCODE='P2022'; END IF;
  ELSE
    SELECT manifest_json INTO manifest FROM public.app_releases WHERE project_id=NEW.project_id AND app_id=NEW.app_id AND id=NEW.app_release_id;
    IF NOT FOUND OR cardinality(NEW.allowed_entry_point_ids)=0 THEN RAISE EXCEPTION 'Select entry points' USING ERRCODE='P2022'; END IF;
    FOREACH entry IN ARRAY NEW.allowed_entry_point_ids LOOP
      IF entry IS NULL OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(manifest->'entry_points') point WHERE point->>'id'=entry) THEN
        RAISE EXCEPTION 'Entry point forbidden' USING ERRCODE='P2022'; END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_app_key_grants BEFORE INSERT ON public.app_api_keys FOR EACH ROW EXECUTE FUNCTION public.validate_app_key_grants();
CREATE FUNCTION public.issue_app_production_key(p_actor_id uuid,p_project_id uuid,p_app_id uuid,p_release_id uuid,
  p_label text,p_allowed text[],p_hash text,p_prefix text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE key public.app_api_keys;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id
    WHERE p.id=p_project_id AND o.owner_user_id=p_actor_id FOR SHARE OF p,o) THEN
    RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  PERFORM 1 FROM public.app_releases WHERE project_id=p_project_id AND app_id=p_app_id AND id=p_release_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'App release not found' USING ERRCODE='P0002'; END IF;
  INSERT INTO public.app_api_keys(project_id,app_id,kind,app_release_id,label,allowed_entry_point_ids,token_hash,display_prefix)
    VALUES(p_project_id,p_app_id,'production',p_release_id,p_label,p_allowed,p_hash,p_prefix) RETURNING * INTO key;
  RETURN to_jsonb(key)-'token_hash';
END $$;
REVOKE ALL ON FUNCTION public.create_app_release(uuid,uuid,uuid,bigint,jsonb,text,text,text),public.issue_app_production_key(uuid,uuid,uuid,uuid,text,text[],text,text),public.validate_app_key_grants() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_app_release(uuid,uuid,uuid,bigint,jsonb,text,text,text),public.issue_app_production_key(uuid,uuid,uuid,uuid,text,text[],text,text),public.validate_app_key_grants() TO service_role;

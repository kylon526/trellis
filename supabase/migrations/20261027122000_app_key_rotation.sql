CREATE FUNCTION public.change_app_key(p_actor_id uuid,p_project_id uuid,p_app_id uuid,p_key_id uuid,
  p_action text,p_hash text,p_prefix text) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE key public.app_api_keys;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id
    WHERE p.id=p_project_id AND o.owner_user_id=p_actor_id FOR SHARE OF p,o) THEN
    RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  SELECT * INTO key FROM public.app_api_keys WHERE project_id=p_project_id AND app_id=p_app_id AND id=p_key_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Key not found' USING ERRCODE='P0002'; END IF;
  IF p_action='rotate' THEN
    IF key.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'KEY_REVOKED' USING ERRCODE='P2023'; END IF;
    UPDATE public.app_api_keys SET token_hash=p_hash,display_prefix=p_prefix,generation=generation+1,updated_at=now()
      WHERE id=p_key_id RETURNING * INTO key;
  ELSIF p_action='revoke' THEN
    UPDATE public.app_api_keys SET revoked_at=COALESCE(revoked_at,now()),updated_at=now() WHERE id=p_key_id RETURNING * INTO key;
  ELSE RAISE EXCEPTION 'Invalid key operation' USING ERRCODE='22023'; END IF;
  RETURN to_jsonb(key)-'token_hash';
END $$;
REVOKE ALL ON FUNCTION public.change_app_key(uuid,uuid,uuid,uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.change_app_key(uuid,uuid,uuid,uuid,text,text,text) TO service_role;
CREATE FUNCTION public.issue_app_preview_key(p_actor_id uuid,p_project_id uuid,p_app_id uuid,p_hash text,p_prefix text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE key public.app_api_keys;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.projects p JOIN public.organizations o ON o.id=p.organization_id
    WHERE p.id=p_project_id AND o.owner_user_id=p_actor_id FOR SHARE OF p,o) THEN
    RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  PERFORM 1 FROM public.apps WHERE project_id=p_project_id AND id=p_app_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'App not found' USING ERRCODE='P0002'; END IF;
  INSERT INTO public.app_api_keys(project_id,app_id,kind,token_hash,display_prefix,label)
    VALUES(p_project_id,p_app_id,'preview',p_hash,p_prefix,'App preview') RETURNING * INTO key;
  RETURN to_jsonb(key)-'token_hash';
END $$;
REVOKE ALL ON FUNCTION public.issue_app_preview_key(uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.issue_app_preview_key(uuid,uuid,uuid,text,text) TO service_role;

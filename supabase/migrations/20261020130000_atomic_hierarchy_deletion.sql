-- PostgREST executes each RPC in one transaction. In particular, a release that
-- wins a race after the preflight must roll back every earlier child deletion.
-- Keep invoker permissions/RLS: these functions cannot access another owner's
-- hierarchy, and only authenticated authors and server cleanup may invoke them.
CREATE FUNCTION public.delete_project_hierarchy(p_project_id uuid, p_allow_default_project boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE project_name text;
BEGIN
  SELECT name INTO project_name FROM public.projects WHERE id = p_project_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Project not found.';
  END IF;
  IF project_name = 'Default Project' AND NOT COALESCE(p_allow_default_project, false) THEN
    RAISE EXCEPTION USING ERRCODE = 'P2008', MESSAGE = 'The Default Project cannot be deleted.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.skill_releases WHERE project_id = p_project_id)
    OR EXISTS (SELECT 1 FROM public.agent_releases WHERE project_id = p_project_id)
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P2006', MESSAGE = 'Retained resource releases protect this hierarchy from deletion.';
  END IF;

  -- Dependency order preserves the resource-reference triggers. Concurrent
  -- publication is coordinated by the retained-reference foreign keys; any
  -- conflict aborts this entire call, including previously deleted Agents.
  DELETE FROM public.agents WHERE project_id = p_project_id;
  DELETE FROM public.skills WHERE project_id = p_project_id;
  DELETE FROM public.tools WHERE project_id = p_project_id;
  DELETE FROM public.mcp_servers WHERE project_id = p_project_id;
  DELETE FROM public.projects WHERE id = p_project_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Project not found.';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.delete_project_hierarchy(uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_project_hierarchy(uuid,boolean) TO authenticated, service_role;

CREATE FUNCTION public.delete_organization_hierarchy(p_organization_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE project_id uuid;
BEGIN
  PERFORM 1 FROM public.organizations WHERE id = p_organization_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Organization not found.';
  END IF;
  FOR project_id IN SELECT id FROM public.projects WHERE organization_id = p_organization_id ORDER BY id LOOP
    PERFORM public.delete_project_hierarchy(project_id, true);
  END LOOP;
  DELETE FROM public.organizations WHERE id = p_organization_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Organization not found.';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.delete_organization_hierarchy(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_organization_hierarchy(uuid) TO authenticated, service_role;

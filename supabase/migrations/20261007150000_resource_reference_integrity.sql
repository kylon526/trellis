-- Serialize dependency deletion with consumer writes, including disconnected
-- graph nodes. Keep these functions invoker-scoped so existing RLS still applies.
CREATE FUNCTION public.skill_resource_references(orchestration jsonb)
RETURNS TABLE(kind text, id text)
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT DISTINCT
    CASE node->>'type' WHEN 'tool' THEN 'tool' ELSE 'mcp-server' END,
    CASE node->>'type' WHEN 'tool' THEN node->'data'->>'toolId'
      ELSE node->'data'->>'serverId' END
  FROM jsonb_array_elements(COALESCE(orchestration->'nodes', '[]'::jsonb)) AS node
  WHERE node->>'type' IN ('tool', 'mcp_node')
    AND COALESCE(CASE node->>'type' WHEN 'tool' THEN node->'data'->>'toolId'
      ELSE node->'data'->>'serverId' END, '') <> '';
$$;

CREATE FUNCTION public.protect_resource_references() RETURNS trigger
LANGUAGE plpgsql VOLATILE SET search_path = '' AS $$
DECLARE
  resource_kind text;
  resource_table text;
  references_json jsonb;
  reference record;
  dependency_exists boolean;
  consumers jsonb;
BEGIN
  -- Checks after waiting for a lock require a fresh committed snapshot. Reject
  -- snapshot-isolated writes rather than silently using stale reference data.
  IF current_setting('transaction_isolation') NOT IN ('read committed', 'read uncommitted') THEN
    RAISE EXCEPTION USING ERRCODE = '40001',
      MESSAGE = 'Resource reference writes require READ COMMITTED isolation.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    resource_kind := CASE TG_TABLE_NAME
      WHEN 'skills' THEN 'skill' WHEN 'tools' THEN 'tool' ELSE 'mcp-server' END;
    PERFORM pg_advisory_xact_lock(hashtextextended(
      'resource-reference:' || OLD.project_id::text || ':' || resource_kind || ':' || OLD.id::text, 0));

    -- A separate query in this VOLATILE function sees consumer commits that
    -- occurred while the exclusive lock was waiting.
    IF resource_kind = 'skill' THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.name, 'href', '/agents/' || a.id::text) ORDER BY a.id), '[]'::jsonb)
      INTO consumers FROM public.agents a
      WHERE a.project_id = OLD.project_id AND OLD.id::text = ANY(a.skills);
    ELSE
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'href', '/skills/' || s.id::text) ORDER BY s.id), '[]'::jsonb)
      INTO consumers FROM public.skills s
      WHERE s.project_id = OLD.project_id AND EXISTS (
        SELECT 1 FROM public.skill_resource_references(s.orchestration) r
        WHERE r.kind = resource_kind AND r.id = OLD.id::text
      );
    END IF;

    IF jsonb_array_length(consumers) > 0 THEN
      RAISE EXCEPTION USING ERRCODE = 'P2001',
        MESSAGE = 'This resource is still in use. Remove references from the linked consumers before deleting it.',
        DETAIL = consumers::text;
    END IF;
    RETURN OLD;
  END IF;

  IF TG_TABLE_NAME = 'agents' THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object('kind', 'skill', 'id', id) ORDER BY id), '[]'::jsonb)
    INTO references_json FROM (SELECT DISTINCT unnest(NEW.skills) AS id) selected;
  ELSE
    SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.kind, r.id), '[]'::jsonb)
    INTO references_json FROM public.skill_resource_references(NEW.orchestration) r;
  END IF;

  -- Stable ordering avoids lock-order inversions when a consumer has several
  -- dependencies. Shared transaction locks allow concurrent consumer saves.
  FOR reference IN SELECT * FROM jsonb_to_recordset(references_json) AS r(kind text, id text)
    ORDER BY r.kind, r.id
  LOOP
    PERFORM pg_advisory_xact_lock_shared(hashtextextended(
      'resource-reference:' || NEW.project_id::text || ':' || reference.kind || ':' || reference.id, 0));
    resource_table := CASE reference.kind
      WHEN 'skill' THEN 'skills' WHEN 'tool' THEN 'tools' ELSE 'mcp_servers' END;
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE project_id = $1 AND id::text = $2)', resource_table)
      INTO dependency_exists USING NEW.project_id, reference.id;
    IF NOT dependency_exists THEN
      RAISE EXCEPTION USING ERRCODE = 'P2002',
        MESSAGE = 'Referenced dependency was deleted or is unavailable in this project. Remove it and try again.',
        DETAIL = jsonb_build_object('kind', reference.kind, 'id', reference.id)::text;
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER protect_agent_skill_references BEFORE INSERT OR UPDATE OF skills, project_id ON public.agents
  FOR EACH ROW EXECUTE FUNCTION public.protect_resource_references();
CREATE TRIGGER protect_skill_dependency_references BEFORE INSERT OR UPDATE OF orchestration, project_id ON public.skills
  FOR EACH ROW EXECUTE FUNCTION public.protect_resource_references();
CREATE TRIGGER protect_skill_deletion BEFORE DELETE ON public.skills
  FOR EACH ROW EXECUTE FUNCTION public.protect_resource_references();
CREATE TRIGGER protect_tool_deletion BEFORE DELETE ON public.tools
  FOR EACH ROW EXECUTE FUNCTION public.protect_resource_references();
CREATE TRIGGER protect_mcp_server_deletion BEFORE DELETE ON public.mcp_servers
  FOR EACH ROW EXECUTE FUNCTION public.protect_resource_references();

REVOKE ALL ON FUNCTION public.skill_resource_references(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.skill_resource_references(jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.protect_resource_references() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.protect_resource_references() TO service_role;

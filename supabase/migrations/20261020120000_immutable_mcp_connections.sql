-- Configuration is immutable; status and credentials are independent operations.
UPDATE public.mcp_servers SET custom_header_keys = COALESCE((
  SELECT jsonb_agg(jsonb_build_object('key', h->>'key', 'required', COALESCE((h->>'required')::boolean, true), 'source', 'runtime') ORDER BY ordinal)
  FROM jsonb_array_elements(custom_header_keys) WITH ORDINALITY AS headers(h, ordinal)
), '[]'::jsonb);

CREATE FUNCTION public.protect_mcp_connection_definition() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE h jsonb; seen text[] := '{}'; header_name text;
BEGIN
  IF TG_OP = 'UPDATE' AND (
    NEW.id IS DISTINCT FROM OLD.id OR NEW.project_id IS DISTINCT FROM OLD.project_id
    OR NEW.name IS DISTINCT FROM OLD.name OR NEW.url IS DISTINCT FROM OLD.url
    OR NEW.health_url IS DISTINCT FROM OLD.health_url OR NEW.auth_type IS DISTINCT FROM OLD.auth_type
    OR NEW.custom_header_keys IS DISTINCT FROM OLD.custom_header_keys
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P2003', MESSAGE = 'MCP_CONNECTION_IMMUTABLE: create a new connection for structural changes';
  END IF;
  IF jsonb_typeof(NEW.custom_header_keys) <> 'array' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid MCP header definitions';
  END IF;
  FOR h IN SELECT value FROM jsonb_array_elements(NEW.custom_header_keys) LOOP
    header_name := lower(h->>'key');
    IF header_name IS NULL OR header_name !~ '^[!#$%&''*+.^_`|~0-9a-z-]+$'
      OR header_name = ANY(seen)
      OR header_name = ANY(ARRAY['authorization','proxy-authorization','x-api-key','cookie','set-cookie','host','content-type','content-length','accept','connection','transfer-encoding'])
      OR COALESCE(h->>'source', 'runtime') NOT IN ('runtime','fixed','credential')
      OR (h->>'source' = 'fixed' AND (jsonb_typeof(h->'value') IS DISTINCT FROM 'string' OR h->>'value' ~ E'[\r\n]'))
      OR (h->>'source' = 'credential' AND COALESCE(h->>'credential_key','') !~ '^[a-zA-Z][a-zA-Z0-9_]*$')
    THEN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid MCP header definition'; END IF;
    seen := array_append(seen, header_name);
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.protect_mcp_connection_definition() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.protect_mcp_connection_definition() TO service_role;
CREATE TRIGGER protect_mcp_connection_definition BEFORE INSERT OR UPDATE ON public.mcp_servers
FOR EACH ROW EXECUTE FUNCTION public.protect_mcp_connection_definition();

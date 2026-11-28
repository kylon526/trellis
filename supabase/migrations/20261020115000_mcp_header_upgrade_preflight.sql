-- Run before freezing definitions or moving tokens. Previously accepted header
-- names may conflict with the new transport/authentication boundary. Leave all
-- rows editable and unchanged so the operator can repair them before retrying.
DO $$
DECLARE incompatible_ids uuid[];
BEGIN
  SELECT array_agg(id ORDER BY id) INTO incompatible_ids FROM (
    SELECT m.id FROM public.mcp_servers m
    WHERE jsonb_typeof(m.custom_header_keys) IS DISTINCT FROM 'array'
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(m.custom_header_keys) = 'array' THEN m.custom_header_keys ELSE '[]'::jsonb END
        ) headers(h)
        WHERE jsonb_typeof(h) IS DISTINCT FROM 'object'
          OR jsonb_typeof(h->'key') IS DISTINCT FROM 'string'
          OR lower(h->>'key') !~ '^[!#$%&''*+.^_`|~0-9a-z-]+$'
          OR lower(h->>'key') = ANY(ARRAY['authorization','proxy-authorization','x-api-key','cookie','set-cookie','host','content-type','content-length','accept','connection','transfer-encoding'])
          OR (h ? 'required' AND jsonb_typeof(h->'required') IS DISTINCT FROM 'boolean')
      )
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(m.custom_header_keys) = 'array' THEN m.custom_header_keys ELSE '[]'::jsonb END
        ) headers(h) GROUP BY lower(h->>'key') HAVING count(*) > 1
      )
    ORDER BY m.id LIMIT 20
  ) incompatible;
  IF incompatible_ids IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P2007',
      MESSAGE = 'MCP_HEADER_UPGRADE_REQUIRED: repair custom header declarations before upgrading',
      DETAIL = 'Connection IDs (up to 20): ' || array_to_string(incompatible_ids, ', '),
      HINT = 'Before retrying, use the existing application to remove reserved, invalid, or duplicate header names. Use the built-in authentication scheme for Authorization or X-API-Key. No configuration or credential values have been changed.';
  END IF;
END;
$$;

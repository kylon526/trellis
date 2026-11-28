-- Vault is already installed by the baseline. Never store plaintext in public records.
ALTER TABLE public.mcp_servers ADD CONSTRAINT mcp_servers_project_identity UNIQUE (project_id, id);
ALTER TABLE public.mcp_servers ADD COLUMN has_auth_token boolean NOT NULL DEFAULT false;
ALTER TABLE public.mcp_servers ADD COLUMN credential_generation bigint NOT NULL DEFAULT 0;

CREATE TABLE public.mcp_connection_credentials (
  connection_id uuid PRIMARY KEY,
  project_id uuid NOT NULL,
  vault_secret_id uuid NOT NULL UNIQUE REFERENCES vault.secrets(id),
  generation bigint NOT NULL CHECK (generation > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  FOREIGN KEY (project_id, connection_id) REFERENCES public.mcp_servers(project_id, id) ON DELETE CASCADE
);
ALTER TABLE public.mcp_connection_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcp_connection_credentials FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_connection_credentials FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.mcp_connection_credentials TO service_role;

DO $$
DECLARE connection record; secret_id uuid;
BEGIN
  FOR connection IN SELECT id, project_id, auth_token FROM public.mcp_servers WHERE nullif(auth_token, '') IS NOT NULL LOOP
    secret_id := vault.create_secret(jsonb_build_object('auth_token', connection.auth_token)::text);
    INSERT INTO public.mcp_connection_credentials(connection_id, project_id, vault_secret_id, generation)
      VALUES (connection.id, connection.project_id, secret_id, 1);
    UPDATE public.mcp_servers SET has_auth_token = true, credential_generation = 1 WHERE id = connection.id;
  END LOOP;
END;
$$;
ALTER TABLE public.mcp_servers DROP COLUMN auth_token;

CREATE FUNCTION public.rotate_mcp_connection_credentials(p_connection_id uuid, p_project_id uuid, p_payload jsonb)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE connection public.mcp_servers; current_secret uuid; next_generation bigint;
BEGIN
  IF NOT (COALESCE(auth.role() = 'service_role', false) OR public.current_user_owns_project(p_project_id)) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Connection is not accessible';
  END IF;
  SELECT * INTO connection FROM public.mcp_servers WHERE id = p_connection_id AND project_id = p_project_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Connection not found'; END IF;
  IF jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR p_payload = '{}'::jsonb THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Credentials must be a non-empty object';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_each(p_payload) e WHERE jsonb_typeof(e.value) <> 'string'
    OR length(e.value #>> '{}') = 0 OR e.value #>> '{}' ~ E'[\r\n]'
    OR NOT (e.key = 'auth_token' AND connection.auth_type <> 'none'
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(connection.custom_header_keys) h WHERE h->>'source' = 'credential' AND h->>'credential_key' = e.key)))
    OR (connection.auth_type <> 'none' AND COALESCE(p_payload->>'auth_token','') = '')
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(connection.custom_header_keys) h
      WHERE h->>'source' = 'credential' AND COALESCE((h->>'required')::boolean, true)
        AND COALESCE(p_payload->>(h->>'credential_key'),'') = '')
  THEN RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Credentials must supply the declared required fields'; END IF;
  SELECT vault_secret_id INTO current_secret FROM public.mcp_connection_credentials WHERE connection_id = p_connection_id;
  IF current_secret IS NULL THEN
    current_secret := vault.create_secret(p_payload::text);
  ELSE
    PERFORM vault.update_secret(current_secret, p_payload::text);
  END IF;
  next_generation := connection.credential_generation + 1;
  INSERT INTO public.mcp_connection_credentials(connection_id, project_id, vault_secret_id, generation, updated_by)
    VALUES (p_connection_id, p_project_id, current_secret, next_generation, auth.uid())
    ON CONFLICT (connection_id) DO UPDATE SET generation = EXCLUDED.generation, updated_at = now(), updated_by = auth.uid();
  UPDATE public.mcp_servers SET has_auth_token = nullif(p_payload->>'auth_token','') IS NOT NULL,
    credential_generation = next_generation WHERE id = p_connection_id;
  RETURN next_generation;
END;
$$;
REVOKE ALL ON FUNCTION public.rotate_mcp_connection_credentials(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rotate_mcp_connection_credentials(uuid, uuid, jsonb) TO authenticated, service_role;

CREATE FUNCTION public.read_mcp_connection_credentials(p_connection_id uuid, p_project_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('generation', COALESCE(c.generation,0), 'values', COALESCE(s.decrypted_secret::jsonb, '{}'::jsonb), 'enabled', m.status <> 'Inactive')
  FROM public.mcp_servers m LEFT JOIN public.mcp_connection_credentials c ON c.connection_id = m.id AND c.project_id = m.project_id
  LEFT JOIN vault.decrypted_secrets s ON s.id = c.vault_secret_id
  WHERE m.id = p_connection_id AND m.project_id = p_project_id;
$$;
REVOKE ALL ON FUNCTION public.read_mcp_connection_credentials(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.read_mcp_connection_credentials(uuid, uuid) TO service_role;

CREATE FUNCTION public.save_mcp_connection(p_definition jsonb, p_credentials jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE connection public.mcp_servers;
BEGIN
  INSERT INTO public.mcp_servers(id, project_id, name, url, health_url, auth_type, custom_header_keys, status)
    VALUES ((p_definition->>'id')::uuid, (p_definition->>'project_id')::uuid, p_definition->>'name', p_definition->>'url',
      nullif(p_definition->>'health_url',''), p_definition->>'auth_type', p_definition->'custom_header_keys', p_definition->>'status')
    ON CONFLICT(id) DO UPDATE SET project_id = EXCLUDED.project_id, name = EXCLUDED.name, url = EXCLUDED.url,
      health_url = EXCLUDED.health_url, auth_type = EXCLUDED.auth_type, custom_header_keys = EXCLUDED.custom_header_keys, status = EXCLUDED.status
    RETURNING * INTO connection;
  IF p_credentials IS NOT NULL THEN
    PERFORM public.rotate_mcp_connection_credentials(connection.id, connection.project_id, p_credentials);
    SELECT * INTO connection FROM public.mcp_servers WHERE id = connection.id;
  END IF;
  RETURN to_jsonb(connection);
END;
$$;
REVOKE ALL ON FUNCTION public.save_mcp_connection(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_mcp_connection(jsonb, jsonb) TO authenticated, service_role;

CREATE FUNCTION public.delete_mcp_vault_secret() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN DELETE FROM vault.secrets WHERE id = OLD.vault_secret_id; RETURN OLD; END;
$$;
REVOKE ALL ON FUNCTION public.delete_mcp_vault_secret() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_mcp_vault_secret() TO service_role;
CREATE TRIGGER delete_mcp_vault_secret AFTER DELETE ON public.mcp_connection_credentials
FOR EACH ROW EXECUTE FUNCTION public.delete_mcp_vault_secret();

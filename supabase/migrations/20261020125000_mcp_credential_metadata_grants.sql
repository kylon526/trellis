-- Public credential metadata is maintained by the Vault rotation transaction.
-- Direct owner writes must not forge a generation or presence flag.
REVOKE INSERT, UPDATE ON public.mcp_servers FROM authenticated;
GRANT INSERT(id,project_id,name,url,health_url,auth_type,custom_header_keys,status,created_at,updated_at)
  ON public.mcp_servers TO authenticated;
GRANT UPDATE(id,project_id,name,url,health_url,auth_type,custom_header_keys,status,updated_at)
  ON public.mcp_servers TO authenticated;

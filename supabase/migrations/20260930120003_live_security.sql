-- JES-1007: fresh Trellis live-runtime baseline.
DO $$
DECLARE
  app_table text;
BEGIN
  FOREACH app_table IN ARRAY ARRAY[
    'organizations',
    'workspaces',
    'projects',
    'agents',
    'mcp_servers',
    'skills',
    'tools',
    'agent_files',
    'file_chunks'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', app_table);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', app_table);
  END LOOP;
END
$$;

ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";

GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";

DO $$
DECLARE
  app_table text;
BEGIN
  FOREACH app_table IN ARRAY ARRAY[
    'organizations',
    'workspaces',
    'projects',
    'agents',
    'mcp_servers',
    'skills',
    'tools',
    'agent_files',
    'file_chunks',
    'checkpoint_blobs',
    'checkpoint_migrations',
    'checkpoint_writes',
    'checkpoints'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', app_table);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', app_table);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', app_table);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', app_table);
  END LOOP;
END
$$;

REVOKE ALL ON ALL SEQUENCES IN SCHEMA "public" FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA "public" FROM "anon";
REVOKE ALL ON ALL SEQUENCES IN SCHEMA "public" FROM "authenticated";
GRANT ALL ON ALL SEQUENCES IN SCHEMA "public" TO "service_role";

REVOKE ALL ON FUNCTION "public"."update_modified_column"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."update_modified_column"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."update_modified_column"() FROM "authenticated";
GRANT EXECUTE ON FUNCTION "public"."update_modified_column"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."update_updated_at_column"() FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."update_updated_at_column"() FROM "anon";
REVOKE ALL ON FUNCTION "public"."update_updated_at_column"() FROM "authenticated";
GRANT EXECUTE ON FUNCTION "public"."update_updated_at_column"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."match_file_chunks"("query_embedding" "public"."vector", "match_threshold" double precision, "match_count" integer, "p_agent_id" "uuid") FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."match_file_chunks"("query_embedding" "public"."vector", "match_threshold" double precision, "match_count" integer, "p_agent_id" "uuid") FROM "anon";
REVOKE ALL ON FUNCTION "public"."match_file_chunks"("query_embedding" "public"."vector", "match_threshold" double precision, "match_count" integer, "p_agent_id" "uuid") FROM "authenticated";
GRANT EXECUTE ON FUNCTION "public"."match_file_chunks"("query_embedding" "public"."vector", "match_threshold" double precision, "match_count" integer, "p_agent_id" "uuid") TO "service_role";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON FUNCTIONS FROM "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT EXECUTE ON FUNCTIONS TO "service_role";

ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON TABLES FROM "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" REVOKE ALL ON TABLES FROM "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";

CREATE FUNCTION "public"."current_user_owns_organization"("target_organization_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET search_path = public
    AS $$
  select exists (
    select 1
    from public.organizations organization_row
    where organization_row.id = target_organization_id
      and organization_row.owner_user_id = auth.uid()
  );
$$;

CREATE FUNCTION "public"."current_user_owns_workspace"("target_workspace_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET search_path = public
    AS $$
  select exists (
    select 1
    from public.workspaces workspace_row
    join public.organizations organization_row
      on organization_row.id = workspace_row.organization_id
    where workspace_row.id = target_workspace_id
      and organization_row.owner_user_id = auth.uid()
  );
$$;

CREATE FUNCTION "public"."current_user_owns_project"("target_project_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET search_path = public
    AS $$
  select exists (
    select 1
    from public.projects project_row
    join public.workspaces workspace_row
      on workspace_row.id = project_row.workspace_id
    join public.organizations organization_row
      on organization_row.id = workspace_row.organization_id
    where project_row.id = target_project_id
      and organization_row.owner_user_id = auth.uid()
  );
$$;

CREATE FUNCTION "public"."current_user_owns_agent"("target_agent_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET search_path = public
    AS $$
  select exists (
    select 1
    from public.agents agent_row
    join public.projects project_row
      on project_row.id = agent_row.project_id
    join public.workspaces workspace_row
      on workspace_row.id = project_row.workspace_id
    join public.organizations organization_row
      on organization_row.id = workspace_row.organization_id
    where agent_row.id = target_agent_id
      and organization_row.owner_user_id = auth.uid()
  );
$$;

CREATE FUNCTION "public"."current_user_owns_agent_file"("target_file_id" "uuid") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET search_path = public
    AS $$
  select exists (
    select 1
    from public.agent_files agent_file_row
    join public.agents agent_row
      on agent_row.id = agent_file_row.agent_id
    join public.projects project_row
      on project_row.id = agent_row.project_id
    join public.workspaces workspace_row
      on workspace_row.id = project_row.workspace_id
    join public.organizations organization_row
      on organization_row.id = workspace_row.organization_id
    where agent_file_row.id = target_file_id
      and organization_row.owner_user_id = auth.uid()
  );
$$;

ALTER FUNCTION public.current_user_owns_organization(uuid) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."current_user_owns_organization"("uuid") FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."current_user_owns_organization"("uuid") FROM "anon";
REVOKE ALL ON FUNCTION "public"."current_user_owns_organization"("uuid") FROM "authenticated";
GRANT EXECUTE ON FUNCTION "public"."current_user_owns_organization"("uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."current_user_owns_organization"("uuid") TO "service_role";

ALTER FUNCTION public.current_user_owns_workspace(uuid) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."current_user_owns_workspace"("uuid") FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."current_user_owns_workspace"("uuid") FROM "anon";
REVOKE ALL ON FUNCTION "public"."current_user_owns_workspace"("uuid") FROM "authenticated";
GRANT EXECUTE ON FUNCTION "public"."current_user_owns_workspace"("uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."current_user_owns_workspace"("uuid") TO "service_role";

ALTER FUNCTION public.current_user_owns_project(uuid) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."current_user_owns_project"("uuid") FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."current_user_owns_project"("uuid") FROM "anon";
REVOKE ALL ON FUNCTION "public"."current_user_owns_project"("uuid") FROM "authenticated";
GRANT EXECUTE ON FUNCTION "public"."current_user_owns_project"("uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."current_user_owns_project"("uuid") TO "service_role";

ALTER FUNCTION public.current_user_owns_agent(uuid) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."current_user_owns_agent"("uuid") FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."current_user_owns_agent"("uuid") FROM "anon";
REVOKE ALL ON FUNCTION "public"."current_user_owns_agent"("uuid") FROM "authenticated";
GRANT EXECUTE ON FUNCTION "public"."current_user_owns_agent"("uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."current_user_owns_agent"("uuid") TO "service_role";

ALTER FUNCTION public.current_user_owns_agent_file(uuid) OWNER TO postgres;

REVOKE ALL ON FUNCTION "public"."current_user_owns_agent_file"("uuid") FROM PUBLIC;
REVOKE ALL ON FUNCTION "public"."current_user_owns_agent_file"("uuid") FROM "anon";
REVOKE ALL ON FUNCTION "public"."current_user_owns_agent_file"("uuid") FROM "authenticated";
GRANT EXECUTE ON FUNCTION "public"."current_user_owns_agent_file"("uuid") TO "authenticated";
GRANT EXECUTE ON FUNCTION "public"."current_user_owns_agent_file"("uuid") TO "service_role";

DO $$
DECLARE
  app_table text;
BEGIN
  FOREACH app_table IN ARRAY ARRAY[
    'organizations',
    'workspaces',
    'projects',
    'agents',
    'mcp_servers',
    'skills',
    'tools',
    'agent_files',
    'file_chunks'
  ]
  LOOP
    EXECUTE format(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO authenticated',
      app_table
    );
  END LOOP;
END
$$;

GRANT EXECUTE ON FUNCTION "public"."match_file_chunks"("query_embedding" "public"."vector", "match_threshold" double precision, "match_count" integer, "p_agent_id" "uuid") TO "authenticated";

CREATE POLICY "organizations_owner_access" ON "public"."organizations"
    FOR ALL
    TO "authenticated"
    USING ("owner_user_id" = "auth"."uid"())
    WITH CHECK ("owner_user_id" = "auth"."uid"());

CREATE POLICY "workspaces_owner_access" ON "public"."workspaces"
    FOR ALL
    TO "authenticated"
    USING ("public"."current_user_owns_organization"("organization_id"))
    WITH CHECK ("public"."current_user_owns_organization"("organization_id"));

CREATE POLICY "projects_owner_access" ON "public"."projects"
    FOR ALL
    TO "authenticated"
    USING ("public"."current_user_owns_workspace"("workspace_id"))
    WITH CHECK ("public"."current_user_owns_workspace"("workspace_id"));

CREATE POLICY "agents_owner_access" ON "public"."agents"
    FOR ALL
    TO "authenticated"
    USING ("public"."current_user_owns_project"("project_id"))
    WITH CHECK ("public"."current_user_owns_project"("project_id"));

CREATE POLICY "mcp_servers_owner_access" ON "public"."mcp_servers"
    FOR ALL
    TO "authenticated"
    USING ("public"."current_user_owns_project"("project_id"))
    WITH CHECK ("public"."current_user_owns_project"("project_id"));

CREATE POLICY "skills_owner_access" ON "public"."skills"
    FOR ALL
    TO "authenticated"
    USING ("public"."current_user_owns_project"("project_id"))
    WITH CHECK ("public"."current_user_owns_project"("project_id"));

CREATE POLICY "tools_owner_access" ON "public"."tools"
    FOR ALL
    TO "authenticated"
    USING ("public"."current_user_owns_project"("project_id"))
    WITH CHECK ("public"."current_user_owns_project"("project_id"));

CREATE POLICY "agent_files_owner_access" ON "public"."agent_files"
    FOR ALL
    TO "authenticated"
    USING ("public"."current_user_owns_agent"("agent_id"))
    WITH CHECK ("public"."current_user_owns_agent"("agent_id"));

CREATE POLICY "file_chunks_owner_access" ON "public"."file_chunks"
    FOR ALL
    TO "authenticated"
    USING (
      "public"."current_user_owns_agent"("agent_id")
      AND "public"."current_user_owns_agent_file"("file_id")
    )
    WITH CHECK (
      "public"."current_user_owns_agent"("agent_id")
      AND "public"."current_user_owns_agent_file"("file_id")
    );

ALTER TABLE public.execution_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.execution_sessions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.execution_sessions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.execution_sessions TO service_role;

ALTER TABLE public.execution_scopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.execution_scopes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.execution_scopes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.execution_scopes TO service_role;

ALTER TABLE public.cost_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cost_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.cost_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.cost_events TO service_role;

REVOKE ALL ON FUNCTION public.execution_scope_descendants(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.execution_scope_descendants(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.execution_scope_cost_summary(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.execution_scope_cost_summary(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.execution_session_cost_summary(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.execution_session_cost_summary(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.execution_scope_cost_events(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.execution_scope_cost_events(uuid) TO service_role;

ALTER TABLE "public"."activity_log" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."activity_log" FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."activity_log" FROM PUBLIC;
REVOKE ALL ON TABLE "public"."activity_log" FROM "anon";
REVOKE ALL ON TABLE "public"."activity_log" FROM "authenticated";
GRANT SELECT, INSERT ON TABLE "public"."activity_log" TO "authenticated";
GRANT ALL ON TABLE "public"."activity_log" TO "service_role";

CREATE POLICY "activity_log_owner_select" ON "public"."activity_log"
    FOR SELECT
    TO "authenticated"
    USING (
      "actor_id" = "auth"."uid"()::"text"
      OR ("project_id" IS NOT NULL AND "public"."current_user_owns_project"("project_id"))
      OR (
        "entity_type" = 'organization'
        AND "entity_id" IS NOT NULL
        AND "public"."current_user_owns_organization"("entity_id")
      )
      OR (
        "entity_type" = 'workspace'
        AND "entity_id" IS NOT NULL
        AND "public"."current_user_owns_workspace"("entity_id")
      )
    );

CREATE POLICY "activity_log_owner_insert" ON "public"."activity_log"
    FOR INSERT
    TO "authenticated"
    WITH CHECK (
      "actor_id" = "auth"."uid"()::"text"
      OR ("project_id" IS NOT NULL AND "public"."current_user_owns_project"("project_id"))
      OR (
        "entity_type" = 'organization'
        AND "entity_id" IS NOT NULL
        AND "public"."current_user_owns_organization"("entity_id")
      )
      OR (
        "entity_type" = 'workspace'
        AND "entity_id" IS NOT NULL
        AND "public"."current_user_owns_workspace"("entity_id")
      )
    );

INSERT INTO "storage"."buckets" ("id", "name", "public")
VALUES ('agent-outputs', 'agent-outputs', false);

CREATE POLICY "authenticated_insert_own_agent_outputs" ON "storage"."objects"
    FOR INSERT
    TO "authenticated"
    WITH CHECK (
      "bucket_id" = 'agent-outputs'
      AND split_part("name", '/', 1) = "auth"."uid"()::text
    );

CREATE POLICY "authenticated_select_own_agent_outputs" ON "storage"."objects"
    FOR SELECT
    TO "authenticated"
    USING (
      "bucket_id" = 'agent-outputs'
      AND split_part("name", '/', 1) = "auth"."uid"()::text
    );

CREATE POLICY "authenticated_update_own_agent_outputs" ON "storage"."objects"
    FOR UPDATE
    TO "authenticated"
    USING (
      "bucket_id" = 'agent-outputs'
      AND split_part("name", '/', 1) = "auth"."uid"()::text
    )
    WITH CHECK (
      "bucket_id" = 'agent-outputs'
      AND split_part("name", '/', 1) = "auth"."uid"()::text
    );

CREATE POLICY "authenticated_delete_own_agent_outputs" ON "storage"."objects"
    FOR DELETE
    TO "authenticated"
    USING (
      "bucket_id" = 'agent-outputs'
      AND split_part("name", '/', 1) = "auth"."uid"()::text
    );

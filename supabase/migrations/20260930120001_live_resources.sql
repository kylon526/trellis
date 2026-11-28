-- JES-1007: fresh Trellis live-runtime baseline.
CREATE TABLE "public"."organizations" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "owner_user_id" uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL
);

ALTER TABLE "public"."organizations" OWNER TO "postgres";

CREATE TABLE "public"."workspaces" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "organization_id" "uuid" NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL
);

ALTER TABLE "public"."workspaces" OWNER TO "postgres";

CREATE TABLE "public"."projects" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "workspace_id" "uuid" NOT NULL
);

ALTER TABLE "public"."projects" OWNER TO "postgres";

ALTER TABLE ONLY "public"."organizations"
    ADD CONSTRAINT "organizations_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."workspaces"
    ADD CONSTRAINT "workspaces_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."projects"
    ADD CONSTRAINT "projects_pkey" PRIMARY KEY ("id");

CREATE INDEX organizations_owner_user_id_idx ON public.organizations (owner_user_id);
CREATE UNIQUE INDEX organizations_owner_name_idx ON public.organizations (owner_user_id, lower(name));
CREATE INDEX "projects_workspace_idx" ON "public"."projects" USING "btree" ("workspace_id", "name");
CREATE UNIQUE INDEX "workspaces_org_name_idx" ON "public"."workspaces" USING "btree" ("organization_id", "lower"("name"));

CREATE TRIGGER "update_projects_updated_at" BEFORE UPDATE ON "public"."projects" FOR EACH ROW EXECUTE FUNCTION "public"."update_updated_at_column"();

ALTER TABLE ONLY "public"."projects"
    ADD CONSTRAINT "projects_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id");

ALTER TABLE ONLY "public"."workspaces"
    ADD CONSTRAINT "workspaces_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id");

CREATE TABLE "public"."agents" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "skills" "text"[] DEFAULT '{}'::"text"[],
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()),
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()),
    "system_prompt" "text",
    "project_id" "uuid" NOT NULL
);

ALTER TABLE "public"."agents" OWNER TO "postgres";

CREATE TABLE "public"."mcp_servers" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "name" "text" NOT NULL,
    "url" "text" NOT NULL,
    "auth_type" "text" NOT NULL,
    "status" "text" DEFAULT 'Active'::"text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "custom_header_keys" jsonb NOT NULL DEFAULT '[]'::jsonb,
    "auth_token" "text",
    "health_url" "text",
    "project_id" "uuid" NOT NULL,
    CONSTRAINT "mcp_servers_auth_type_check" CHECK (("auth_type" = ANY (ARRAY['none'::"text", 'api_key'::"text", 'bearer'::"text"]))),
    CONSTRAINT "mcp_servers_status_check" CHECK (("status" = ANY (ARRAY['Active'::"text", 'Inactive'::"text", 'Error'::"text"])))
);

ALTER TABLE "public"."mcp_servers" OWNER TO "postgres";

CREATE TABLE "public"."skills" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "description" "text",
    "mcp_servers" "text"[] DEFAULT '{}'::"text"[],
    "system_prompt" "text",
    "state_schema" "jsonb",
    "persistence" "jsonb",
    "interrupts" "jsonb",
    "orchestration" "jsonb",
    "compiled_manifest" "jsonb",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()),
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()),
    "name" "text",
    "project_id" "uuid" NOT NULL,
    "custom_types" "jsonb" DEFAULT '{}'::"jsonb",
    "model" jsonb DEFAULT '{"provider":"openai","model_name":"gpt-5.6-luna","reasoning_effort":"none","temperature":0.7,"max_tokens":4096}'::jsonb
);

ALTER TABLE "public"."skills" OWNER TO "postgres";

CREATE TABLE "public"."tools" (
    "id" "uuid" DEFAULT "extensions"."uuid_generate_v4"() NOT NULL,
    "name" "text" NOT NULL,
    "description" "text",
    "prompt_template" "text",
    "input_schema" "jsonb",
    "output_schema" "jsonb",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()),
    "updated_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()),
    "project_id" "uuid" NOT NULL
);

ALTER TABLE "public"."tools" OWNER TO "postgres";

ALTER TABLE ONLY "public"."agents"
    ADD CONSTRAINT "agents_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."mcp_servers"
    ADD CONSTRAINT "mcp_servers_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."skills"
    ADD CONSTRAINT "skills_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."tools"
    ADD CONSTRAINT "tools_pkey" PRIMARY KEY ("id");

CREATE TRIGGER update_mcp_servers_modtime BEFORE UPDATE ON public.mcp_servers FOR EACH ROW EXECUTE FUNCTION public.update_modified_column();

ALTER TABLE ONLY "public"."agents"
    ADD CONSTRAINT "agents_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id");

ALTER TABLE ONLY "public"."mcp_servers"
    ADD CONSTRAINT "mcp_servers_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id");

ALTER TABLE ONLY "public"."skills"
    ADD CONSTRAINT "skills_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id");

ALTER TABLE ONLY "public"."tools"
    ADD CONSTRAINT "tools_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id");


CREATE TABLE "public"."agent_files" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "agent_id" "uuid" NOT NULL,
    "filename" "text" NOT NULL,
    "usage_type" "text" NOT NULL,
    "file_path" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "updated_at" timestamp with time zone,
    CONSTRAINT "agent_files_usage_type_check" CHECK (("usage_type" = ANY (ARRAY['instruction'::"text", 'reference'::"text"])))
);

ALTER TABLE "public"."agent_files" OWNER TO "postgres";

CREATE TABLE "public"."file_chunks" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "file_id" "uuid" NOT NULL,
    "agent_id" "uuid" NOT NULL,
    "content" "text" NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb",
    "embedding" "public"."vector"(1536)
);

ALTER TABLE "public"."file_chunks" OWNER TO "postgres";

ALTER TABLE ONLY "public"."agent_files"
    ADD CONSTRAINT "agent_files_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."file_chunks"
    ADD CONSTRAINT "file_chunks_pkey" PRIMARY KEY ("id");

CREATE INDEX "agent_files_agent_id_idx" ON "public"."agent_files" USING "btree" ("agent_id");
CREATE INDEX "file_chunks_agent_id_idx" ON "public"."file_chunks" USING "btree" ("agent_id");
CREATE INDEX "file_chunks_embedding_idx" ON "public"."file_chunks" USING "hnsw" ("embedding" "public"."vector_ip_ops");
CREATE INDEX "file_chunks_file_id_idx" ON "public"."file_chunks" USING "btree" ("file_id");

CREATE FUNCTION "public"."match_file_chunks"("query_embedding" "public"."vector", "match_threshold" double precision, "match_count" integer, "p_agent_id" "uuid") RETURNS TABLE("id" "uuid", "content" "text", "metadata" "jsonb", "similarity" double precision)
    LANGUAGE "sql" STABLE
    SET search_path = public
    AS $$
  select
    file_chunks.id,
    file_chunks.content,
    file_chunks.metadata,
    1 - (file_chunks.embedding <=> query_embedding) as similarity
  from file_chunks
  where agent_id = p_agent_id
    and 1 - (file_chunks.embedding <=> query_embedding) > match_threshold
  order by file_chunks.embedding <=> query_embedding
  limit match_count;
$$;

ALTER FUNCTION "public"."match_file_chunks"("query_embedding" "public"."vector", "match_threshold" double precision, "match_count" integer, "p_agent_id" "uuid") OWNER TO "postgres";

ALTER TABLE ONLY "public"."agent_files"
    ADD CONSTRAINT "agent_files_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."file_chunks"
    ADD CONSTRAINT "file_chunks_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."file_chunks"
    ADD CONSTRAINT "file_chunks_file_id_fkey" FOREIGN KEY ("file_id") REFERENCES "public"."agent_files"("id") ON DELETE CASCADE;

CREATE UNIQUE INDEX skills_project_name_unique_idx
ON public.skills (project_id, lower(btrim(name)))
WHERE name IS NOT NULL AND btrim(name) <> '';

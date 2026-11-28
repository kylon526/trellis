-- JES-1007: fresh Trellis live-runtime baseline.
CREATE TABLE "public"."checkpoint_blobs" (
    "thread_id" "text" NOT NULL,
    "checkpoint_ns" "text" DEFAULT ''::"text" NOT NULL,
    "channel" "text" NOT NULL,
    "version" "text" NOT NULL,
    "type" "text" NOT NULL,
    "blob" "bytea"
);

ALTER TABLE "public"."checkpoint_blobs" OWNER TO "postgres";

CREATE TABLE "public"."checkpoint_migrations" (
    "v" integer NOT NULL
);

ALTER TABLE "public"."checkpoint_migrations" OWNER TO "postgres";

CREATE TABLE "public"."checkpoint_writes" (
    "thread_id" "text" NOT NULL,
    "checkpoint_ns" "text" DEFAULT ''::"text" NOT NULL,
    "checkpoint_id" "text" NOT NULL,
    "task_id" "text" NOT NULL,
    "idx" integer NOT NULL,
    "channel" "text" NOT NULL,
    "type" "text",
    "blob" "bytea" NOT NULL
);

ALTER TABLE "public"."checkpoint_writes" OWNER TO "postgres";

CREATE TABLE "public"."checkpoints" (
    "thread_id" "text" NOT NULL,
    "checkpoint_ns" "text" DEFAULT ''::"text" NOT NULL,
    "checkpoint_id" "text" NOT NULL,
    "parent_checkpoint_id" "text",
    "type" "text",
    "checkpoint" "jsonb" NOT NULL,
    "metadata" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL
);

ALTER TABLE "public"."checkpoints" OWNER TO "postgres";

ALTER TABLE ONLY "public"."checkpoint_blobs"
    ADD CONSTRAINT "checkpoint_blobs_pkey" PRIMARY KEY ("thread_id", "checkpoint_ns", "channel", "version");

ALTER TABLE ONLY "public"."checkpoint_migrations"
    ADD CONSTRAINT "checkpoint_migrations_pkey" PRIMARY KEY ("v");

ALTER TABLE ONLY "public"."checkpoint_writes"
    ADD CONSTRAINT "checkpoint_writes_pkey" PRIMARY KEY ("thread_id", "checkpoint_ns", "checkpoint_id", "task_id", "idx");

ALTER TABLE ONLY "public"."checkpoints"
    ADD CONSTRAINT "checkpoints_pkey" PRIMARY KEY ("thread_id", "checkpoint_ns", "checkpoint_id");

-- Baseline matches the installed PostgresSaver schema (migration versions 0–4).
INSERT INTO public.checkpoint_migrations (v) VALUES (0), (1), (2), (3), (4);

CREATE TABLE "public"."execution_sessions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "completed_at" timestamp with time zone,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "actor_id" "text" NOT NULL,
    "actor_type" "text" NOT NULL,
    "project_id" "uuid" NOT NULL,
    "thread_id" "text" NOT NULL,
    "request_id" "uuid" NOT NULL,
    "root_action_type" "text" NOT NULL,
    "root_action_label" "text" NOT NULL,
    "metadata_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    CONSTRAINT "execution_sessions_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'completed'::"text", 'interrupted'::"text", 'failed'::"text"]))),
    CONSTRAINT "execution_sessions_actor_type_check" CHECK (("actor_type" = ANY (ARRAY['user'::"text", 'api_key'::"text", 'system'::"text"])))
);

ALTER TABLE "public"."execution_sessions" OWNER TO "postgres";

CREATE TABLE "public"."execution_scopes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "session_id" "uuid" NOT NULL,
    "parent_scope_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "completed_at" timestamp with time zone,
    "status" "text" DEFAULT 'active'::"text" NOT NULL,
    "scope_type" "text" NOT NULL,
    "entity_type" "text" NOT NULL,
    "entity_id" "text" NOT NULL,
    "display_name" "text" NOT NULL,
    "sequence_no" integer DEFAULT 0 NOT NULL,
    "thread_id" "text" NOT NULL,
    "request_id" "uuid" NOT NULL,
    "metadata_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    CONSTRAINT "execution_scopes_status_check" CHECK (("status" = ANY (ARRAY['active'::"text", 'completed'::"text", 'interrupted'::"text", 'failed'::"text"]))),
    CONSTRAINT "execution_scopes_scope_type_check" CHECK (("scope_type" = ANY (ARRAY['agent_run'::"text", 'skill_run'::"text", 'tool_run'::"text", 'help_chat'::"text"])))
);

ALTER TABLE "public"."execution_scopes" OWNER TO "postgres";

CREATE TABLE "public"."cost_events" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "created_at" timestamp with time zone DEFAULT "timezone"('utc'::"text", "now"()) NOT NULL,
    "session_id" "uuid" NOT NULL,
    "scope_id" "uuid" NOT NULL,
    "cost_source_type" "text" NOT NULL,
    "provider" "text",
    "vendor_operation" "text",
    "model" "text",
    "currency" "text" DEFAULT 'USD'::"text" NOT NULL,
    "amount_usd" numeric(18,8) DEFAULT 0 NOT NULL,
    "prompt_tokens" bigint DEFAULT 0 NOT NULL,
    "completion_tokens" bigint DEFAULT 0 NOT NULL,
    "total_tokens" bigint DEFAULT 0 NOT NULL,
    "cached_prompt_tokens" bigint DEFAULT 0 NOT NULL,
    "reasoning_tokens" bigint DEFAULT 0 NOT NULL,
    "input_cost_usd" numeric(18,8) DEFAULT 0 NOT NULL,
    "output_cost_usd" numeric(18,8) DEFAULT 0 NOT NULL,
    "input_price_usd_per_1m" numeric(18,8),
    "cached_input_price_usd_per_1m" numeric(18,8),
    "output_price_usd_per_1m" numeric(18,8),
    "pricing_version" "text",
    "usage_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "metadata_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL
);

ALTER TABLE "public"."cost_events" OWNER TO "postgres";

ALTER TABLE ONLY "public"."execution_sessions"
    ADD CONSTRAINT "execution_sessions_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."execution_scopes"
    ADD CONSTRAINT "execution_scopes_pkey" PRIMARY KEY ("id");

ALTER TABLE ONLY "public"."cost_events"
    ADD CONSTRAINT "cost_events_pkey" PRIMARY KEY ("id");

CREATE INDEX "idx_execution_sessions_project_thread" ON "public"."execution_sessions" USING "btree" ("project_id", "thread_id", "created_at" DESC);
CREATE INDEX "idx_execution_sessions_root_action" ON "public"."execution_sessions" USING "btree" ("project_id", "root_action_type", "created_at" DESC);
CREATE INDEX "idx_execution_scopes_session_parent" ON "public"."execution_scopes" USING "btree" ("session_id", "parent_scope_id", "created_at" ASC);
CREATE INDEX "idx_execution_scopes_thread" ON "public"."execution_scopes" USING "btree" ("thread_id", "scope_type", "entity_type", "entity_id");
CREATE INDEX "idx_cost_events_session_scope" ON "public"."cost_events" USING "btree" ("session_id", "scope_id", "created_at" DESC);
CREATE INDEX "idx_cost_events_scope" ON "public"."cost_events" USING "btree" ("scope_id", "created_at" DESC);

ALTER TABLE ONLY "public"."execution_sessions"
    ADD CONSTRAINT "execution_sessions_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."execution_scopes"
    ADD CONSTRAINT "execution_scopes_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "public"."execution_sessions"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."execution_scopes"
    ADD CONSTRAINT "execution_scopes_parent_scope_id_fkey" FOREIGN KEY ("parent_scope_id") REFERENCES "public"."execution_scopes"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."cost_events"
    ADD CONSTRAINT "cost_events_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "public"."execution_sessions"("id") ON DELETE CASCADE;

ALTER TABLE ONLY "public"."cost_events"
    ADD CONSTRAINT "cost_events_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "public"."execution_scopes"("id") ON DELETE CASCADE;

CREATE FUNCTION "public"."execution_scope_descendants"("p_scope_id" "uuid")
RETURNS TABLE("scope_id" "uuid")
LANGUAGE "sql"
STABLE
AS $$
  WITH RECURSIVE scope_tree AS (
    SELECT es.id
    FROM public.execution_scopes es
    WHERE es.id = p_scope_id

    UNION ALL

    SELECT child.id
    FROM public.execution_scopes child
    INNER JOIN scope_tree parent ON child.parent_scope_id = parent.id
  )
  SELECT id AS scope_id
  FROM scope_tree;
$$;

CREATE FUNCTION "public"."execution_scope_cost_summary"("p_scope_id" "uuid")
RETURNS TABLE(
  "direct_amount_usd" numeric,
  "rolled_up_amount_usd" numeric,
  "direct_total_tokens" bigint,
  "rolled_up_total_tokens" bigint,
  "direct_cached_prompt_tokens" bigint,
  "rolled_up_cached_prompt_tokens" bigint,
  "direct_reasoning_tokens" bigint,
  "rolled_up_reasoning_tokens" bigint
)
LANGUAGE "sql"
STABLE
AS $$
  WITH RECURSIVE scope_tree AS (
    SELECT es.id
    FROM public.execution_scopes es
    WHERE es.id = p_scope_id

    UNION ALL

    SELECT child.id
    FROM public.execution_scopes child
    INNER JOIN scope_tree parent ON child.parent_scope_id = parent.id
  ),
  direct_costs AS (
    SELECT
      COALESCE(SUM(ce.amount_usd), 0) AS amount_usd,
      COALESCE(SUM(ce.total_tokens), 0) AS total_tokens,
      COALESCE(SUM(ce.cached_prompt_tokens), 0) AS cached_prompt_tokens,
      COALESCE(SUM(ce.reasoning_tokens), 0) AS reasoning_tokens
    FROM public.cost_events ce
    WHERE ce.scope_id = p_scope_id
  ),
  rolled_up_costs AS (
    SELECT
      COALESCE(SUM(ce.amount_usd), 0) AS amount_usd,
      COALESCE(SUM(ce.total_tokens), 0) AS total_tokens,
      COALESCE(SUM(ce.cached_prompt_tokens), 0) AS cached_prompt_tokens,
      COALESCE(SUM(ce.reasoning_tokens), 0) AS reasoning_tokens
    FROM public.cost_events ce
    WHERE ce.scope_id IN (SELECT id FROM scope_tree)
  )
  SELECT
    direct_costs.amount_usd,
    rolled_up_costs.amount_usd,
    direct_costs.total_tokens,
    rolled_up_costs.total_tokens,
    direct_costs.cached_prompt_tokens,
    rolled_up_costs.cached_prompt_tokens,
    direct_costs.reasoning_tokens,
    rolled_up_costs.reasoning_tokens
  FROM direct_costs, rolled_up_costs;
$$;

CREATE FUNCTION "public"."execution_session_cost_summary"("p_session_id" "uuid")
RETURNS TABLE(
  "amount_usd" numeric,
  "total_tokens" bigint,
  "cached_prompt_tokens" bigint,
  "reasoning_tokens" bigint
)
LANGUAGE "sql"
STABLE
AS $$
  SELECT
    COALESCE(SUM(ce.amount_usd), 0) AS amount_usd,
    COALESCE(SUM(ce.total_tokens), 0) AS total_tokens,
    COALESCE(SUM(ce.cached_prompt_tokens), 0) AS cached_prompt_tokens,
    COALESCE(SUM(ce.reasoning_tokens), 0) AS reasoning_tokens
  FROM public.cost_events ce
  WHERE ce.session_id = p_session_id;
$$;

CREATE FUNCTION "public"."execution_scope_cost_events"("p_scope_id" "uuid")
RETURNS TABLE(
  "event_id" "uuid",
  "session_id" "uuid",
  "scope_id" "uuid",
  "scope_type" "text",
  "entity_type" "text",
  "entity_id" "text",
  "display_name" "text",
  "created_at" timestamp with time zone,
  "cost_source_type" "text",
  "provider" "text",
  "vendor_operation" "text",
  "model" "text",
  "currency" "text",
  "amount_usd" numeric,
  "prompt_tokens" bigint,
  "completion_tokens" bigint,
  "total_tokens" bigint,
  "cached_prompt_tokens" bigint,
  "reasoning_tokens" bigint,
  "input_cost_usd" numeric,
  "output_cost_usd" numeric,
  "pricing_version" "text",
  "usage_json" "jsonb",
  "metadata_json" "jsonb"
)
LANGUAGE "sql"
STABLE
AS $$
  WITH RECURSIVE scope_tree AS (
    SELECT es.id, es.scope_type, es.entity_type, es.entity_id, es.display_name
    FROM public.execution_scopes es
    WHERE es.id = p_scope_id

    UNION ALL

    SELECT child.id, child.scope_type, child.entity_type, child.entity_id, child.display_name
    FROM public.execution_scopes child
    INNER JOIN scope_tree parent ON child.parent_scope_id = parent.id
  )
  SELECT
    ce.id AS event_id,
    ce.session_id,
    ce.scope_id,
    scope_tree.scope_type,
    scope_tree.entity_type,
    scope_tree.entity_id,
    scope_tree.display_name,
    ce.created_at,
    ce.cost_source_type,
    ce.provider,
    ce.vendor_operation,
    ce.model,
    ce.currency,
    ce.amount_usd,
    ce.prompt_tokens,
    ce.completion_tokens,
    ce.total_tokens,
    ce.cached_prompt_tokens,
    ce.reasoning_tokens,
    ce.input_cost_usd,
    ce.output_cost_usd,
    ce.pricing_version,
    ce.usage_json,
    ce.metadata_json
  FROM public.cost_events ce
  INNER JOIN scope_tree ON scope_tree.id = ce.scope_id;
$$;


CREATE TABLE "public"."activity_log" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "occurred_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "actor_id" "text",
    "actor_type" "text" DEFAULT 'system'::"text" NOT NULL,
    "project_id" "uuid",
    "entity_type" "text",
    "entity_id" "uuid",
    "action" "text" NOT NULL,
    "status" "text" DEFAULT 'succeeded'::"text" NOT NULL,
    "thread_id" "text",
    "request_id" "text",
    "activity_group_id" "text",
    "summary_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "error_json" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    CONSTRAINT "activity_log_actor_type_check" CHECK (("actor_type" = ANY (ARRAY['user'::"text", 'system'::"text", 'api_key'::"text"]))),
    CONSTRAINT "activity_log_status_check" CHECK (("status" = ANY (ARRAY['succeeded'::"text", 'failed'::"text", 'started'::"text", 'completed'::"text", 'interrupted'::"text", 'resumed'::"text", 'denied'::"text"])))
);

ALTER TABLE "public"."activity_log" OWNER TO "postgres";

ALTER TABLE ONLY "public"."activity_log"
    ADD CONSTRAINT "activity_log_pkey" PRIMARY KEY ("id");

CREATE INDEX "activity_log_actor_idx" ON "public"."activity_log" USING "btree" ("actor_id", "occurred_at" DESC);
CREATE INDEX "activity_log_entity_idx" ON "public"."activity_log" USING "btree" ("entity_type", "entity_id", "occurred_at" DESC);
CREATE INDEX "activity_log_occurred_at_idx" ON "public"."activity_log" USING "btree" ("occurred_at" DESC);
CREATE INDEX "activity_log_project_idx" ON "public"."activity_log" USING "btree" ("project_id", "occurred_at" DESC);
CREATE INDEX "activity_log_project_action_idx" ON "public"."activity_log" USING "btree" ("project_id", "action", "occurred_at" DESC);
CREATE INDEX "activity_log_thread_idx" ON "public"."activity_log" USING "btree" ("thread_id", "occurred_at" DESC) WHERE "thread_id" IS NOT NULL;

ALTER TABLE ONLY "public"."activity_log"
    ADD CONSTRAINT "activity_log_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE SET NULL;


CREATE INDEX "activity_log_group_idx"
    ON "public"."activity_log" USING "btree" ("project_id", "activity_group_id", "occurred_at" DESC)
    WHERE "activity_group_id" IS NOT NULL;

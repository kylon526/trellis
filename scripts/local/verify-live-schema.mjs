import assert from "node:assert/strict";
import nextEnv from "@next/env";
import pg from "pg";

nextEnv.loadEnvConfig(process.cwd());
const connectionString = process.env.DATABASE_URL || process.env.DB_URL;
if (!connectionString || !["localhost", "127.0.0.1", "::1", "[::1]"].includes(new URL(connectionString).hostname)) {
  throw new Error("Live-schema verification requires a local PostgreSQL connection.");
}
const client = new pg.Client({ connectionString });
await client.connect();
try {
  const authoring = ["app_release_lifecycle", "app_releases", "app_release_agents", "app_release_skills", "app_release_connections", "apps", "app_working_agent_releases", "app_working_skill_releases", "app_working_connections", "organizations", "projects", "agents", "skills", "tools", "mcp_servers", "agent_files", "file_chunks", "skill_releases", "skill_release_connections", "agent_releases", "agent_release_skills", "agent_working_skill_bindings"];
  const serverOnly = ["app_runtime_contexts", "app_api_keys", "checkpoints", "checkpoint_blobs", "checkpoint_writes", "checkpoint_migrations", "skill_run_checkpoints", "execution_sessions", "execution_scopes", "cost_events", "mcp_connection_credentials", "runtime_contexts"];
  const retired = ["workspaces", "orchestrators", "deployments", "deployment_snapshots", "deployment_history", "deployment_environments"];
  const tables = await client.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
  const names = new Set(tables.rows.map(row => row.tablename));
  for (const name of [...authoring, ...serverOnly, "activity_log"]) assert(names.has(name), `Missing ${name}`);
  for (const name of retired) assert(!names.has(name), `Retired table ${name} remains`);
  const columns = await client.query(`SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND (column_name IN ('orchestrator_order', 'sub_agents', 'deployment_id', 'environment', 'resource_version', 'workspace_id')
    OR (table_name = 'agents' AND column_name IN ('compiled_manifest', 'status')))`);
  assert.equal(columns.rowCount, 0, "Retired schema fields remain");
  const plaintextMcpSecret = await client.query(`SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'mcp_servers' AND column_name = 'auth_token'`);
  assert.equal(plaintextMcpSecret.rowCount, 0, "MCP credentials must not remain in public configuration");
  const credentialRead = await client.query(`SELECT
    has_function_privilege('authenticated','public.read_mcp_connection_credentials(uuid,uuid)','EXECUTE') AS author,
    has_function_privilege('anon','public.read_mcp_connection_credentials(uuid,uuid)','EXECUTE') AS anonymous`);
  assert.deepEqual(credentialRead.rows[0], { author: false, anonymous: false });
  for (const column of ["has_auth_token", "credential_generation"]) {
    const metadataWrites = await client.query(`SELECT has_column_privilege('authenticated','public.mcp_servers',$1,'INSERT') AS can_insert,
      has_column_privilege('authenticated','public.mcp_servers',$1,'UPDATE') AS can_update`, [column]);
    assert.deepEqual(metadataWrites.rows[0], { can_insert: false, can_update: false });
  }
  for (const name of ["app_release_lifecycle", "apps", "app_working_agent_releases", "app_working_skill_releases", "app_working_connections", "app_releases", "app_release_agents", "app_release_skills", "app_release_connections", "skill_releases", "skill_release_connections", "agent_releases", "agent_release_skills", "agent_working_skill_bindings"]) {
    const writes = await client.query(`SELECT has_table_privilege('authenticated',$1,'INSERT') AS can_insert,
      has_table_privilege('authenticated',$1,'UPDATE') AS can_update,
      has_table_privilege('authenticated',$1,'DELETE') AS can_delete`, [`public.${name}`]);
    assert.deepEqual(writes.rows[0], { can_insert: false, can_update: false, can_delete: false });
  }
  for (const table of ["skills", "agents"]) {
    const revision = await client.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public'
      AND table_name = $1 AND column_name IN ('draft_revision','next_release_version') ORDER BY column_name`, [table]);
    assert.deepEqual(revision.rows, [{ column_name: "draft_revision" }, { column_name: "next_release_version" }]);
  }
  const agentPublication = await client.query(`SELECT has_function_privilege('authenticated',
    'public.create_agent_release(uuid,uuid,uuid,bigint,jsonb,text,text,text)','EXECUTE') AS can_publish`);
  assert.equal(agentPublication.rows[0].can_publish, false, "Authors must not submit unvalidated Agent snapshots");
  for (const signature of [
    "public.read_app_release_lifecycle(uuid,uuid,uuid,uuid)",
    "public.retire_app_release(uuid,uuid,uuid,uuid,timestamptz,text)",
    "public.cancel_app_release_retirement(uuid,uuid,uuid,uuid)",
    "public.complete_due_app_release_retirement(uuid)",
    "public.complete_app_release_retirements()",
    "public.app_release_active_key_count(uuid,timestamptz)",
    "public.create_app(uuid,uuid,text,text,text,text)",
    "public.save_app_composition(uuid,uuid,uuid,bigint,text,text,jsonb)",
    "public.create_app_release(uuid,uuid,uuid,bigint,jsonb,text,text,text)",
    "public.issue_app_production_key(uuid,uuid,uuid,uuid,text,text[],text,text,timestamptz)",
    "public.issue_app_preview_key(uuid,uuid,uuid,text,text)",
    "public.change_app_key(uuid,uuid,uuid,uuid,text,text,text)",
    "public.claim_app_run(uuid,text,uuid,text,uuid,uuid,uuid,bigint,text,text,uuid,text,text,text,uuid,uuid)",
  ]) {
    const grants = await client.query(`SELECT has_function_privilege('authenticated',$1,'EXECUTE') AS author,
      has_function_privilege('anon',$1,'EXECUTE') AS anonymous, has_function_privilege('service_role',$1,'EXECUTE') AS server`, [signature]);
    assert.deepEqual(grants.rows[0], { author: false, anonymous: false, server: true }, `${signature} must be server-only`);
  }
  const retiredAvailability = await client.query("SELECT to_regprocedure('public.update_app_release_lifecycle(uuid,uuid,uuid,uuid,text,timestamptz)') AS fn");
  assert.deepEqual(retiredAvailability.rows, [{ fn: null }], "Standalone release availability updates must be removed");
  const retirementJob = await client.query("SELECT schedule, command, active FROM cron.job WHERE jobname = 'complete-app-release-retirements'");
  assert.deepEqual(retirementJob.rows, [{ schedule: "* * * * *", command: "SELECT public.complete_app_release_retirements()", active: true }],
    "pg_cron must complete due App release retirements");
  const projectParent = await client.query(`SELECT is_nullable FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'projects' AND column_name = 'organization_id'`);
  assert.deepEqual(projectParent.rows, [{ is_nullable: "NO" }], "Projects must belong directly to Organizations");
  const projectForeignKey = await client.query(`SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
    WHERE conrelid = 'public.projects'::regclass AND conname = 'projects_organization_id_fkey'`);
  assert.match(projectForeignKey.rows[0]?.definition, /FOREIGN KEY \(organization_id\) REFERENCES organizations\(id\)/);
  const retiredWorkspaceHelper = await client.query("SELECT to_regprocedure('public.current_user_owns_workspace(uuid)') AS helper");
  assert.deepEqual(retiredWorkspaceHelper.rows, [{ helper: null }]);
  for (const name of [...authoring, "activity_log", "execution_sessions", "execution_scopes", "cost_events", "mcp_connection_credentials", "runtime_contexts", "app_api_keys", "app_runtime_contexts"]) {
    const result = await client.query("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = $1::regclass", [`public.${name}`]);
    assert.deepEqual(result.rows[0], { relrowsecurity: true, relforcerowsecurity: true }, `${name} must enforce RLS`);
  }
  for (const name of [...authoring, ...serverOnly, "activity_log"]) {
    const result = await client.query(`SELECT has_table_privilege('anon', $1, 'SELECT') AS anonymous,
      has_table_privilege('authenticated', $1, 'SELECT') AS authenticated,
      (has_table_privilege('service_role', $1, 'SELECT')
      AND has_table_privilege('service_role', $1, 'INSERT')
      AND has_table_privilege('service_role', $1, 'UPDATE')
      AND has_table_privilege('service_role', $1, 'DELETE')) AS service`, [`public.${name}`]);
    assert.equal(result.rows[0].anonymous, false, `${name} allows anonymous access`);
    assert.equal(result.rows[0].authenticated, !serverOnly.includes(name), `${name} has incorrect client grants`);
    assert.equal(result.rows[0].service, true, `${name} lacks server grants`);
  }
  for (const table of ["skills", "tools", "agents"]) {
    const tags = await client.query(`SELECT is_nullable, udt_name, column_default FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'tags'`, [table]);
    assert.equal(tags.rows[0]?.is_nullable, "NO", `${table} tags must be non-null`);
    assert.equal(tags.rows[0]?.udt_name, "_text", `${table} tags must be a text array`);
    assert.match(tags.rows[0]?.column_default, /\{\}/);
    const trigger = await client.query(`SELECT tgname FROM pg_trigger WHERE tgrelid = $1::regclass
      AND tgfoid = 'public.normalize_resource_tags_on_write()'::regprocedure AND NOT tgisinternal`, [`public.${table}`]);
    assert.equal(trigger.rowCount, 1, `${table} must normalize tags on writes`);
  }
  const normalizedTags = await client.query("SELECT public.normalize_resource_tags($1::text[]) AS tags", [[" Support ", "support", "RESEARCH", "", " ", null]]);
  assert.deepEqual(normalizedTags.rows[0].tags, ["research", "support"]);
  const emptyTags = await client.query("SELECT public.normalize_resource_tags(NULL) AS tags");
  assert.deepEqual(emptyTags.rows[0].tags, []);
  const referenceTriggers = await client.query(`SELECT c.relname AS table_name, t.tgname
    FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
    WHERE t.tgfoid = 'public.protect_resource_references()'::regprocedure AND NOT t.tgisinternal
    ORDER BY c.relname, t.tgname`);
  assert.deepEqual(referenceTriggers.rows, [
    { table_name: "agents", tgname: "protect_agent_skill_references" },
    { table_name: "mcp_servers", tgname: "protect_mcp_server_deletion" },
    { table_name: "skills", tgname: "protect_skill_deletion" },
    { table_name: "skills", tgname: "protect_skill_dependency_references" },
    { table_name: "tools", tgname: "protect_tool_deletion" },
  ]);
  const graphReferences = await client.query(`SELECT * FROM public.skill_resource_references($1::jsonb) ORDER BY kind, id`, [JSON.stringify({ nodes: [
    { type: "tool", data: { toolId: "tool-id" } },
    { type: "tool", data: { toolId: "tool-id" } },
    { type: "mcp_node", data: { serverId: "server-id" } },
    { type: "tool", data: {} },
    { type: "response", data: { toolId: "ignored" } },
  ] })]);
  assert.deepEqual(graphReferences.rows, [{ kind: "mcp-server", id: "server-id" }, { kind: "tool", id: "tool-id" }]);
  const immutableConnection = await client.query(`SELECT tgname FROM pg_trigger
    WHERE tgrelid = 'public.mcp_servers'::regclass AND NOT tgisinternal
      AND tgfoid = 'public.protect_mcp_connection_definition()'::regprocedure`);
  assert.deepEqual(immutableConnection.rows, [{ tgname: "protect_mcp_connection_definition" }]);
  const referenceFunction = await client.query(`SELECT prosecdef, provolatile FROM pg_proc
    WHERE oid = 'public.protect_resource_references()'::regprocedure`);
  assert.deepEqual(referenceFunction.rows, [{ prosecdef: false, provolatile: "v" }]);
  const bucket = await client.query("SELECT public FROM storage.buckets WHERE id = 'agent-outputs'");
  assert.deepEqual(bucket.rows, [{ public: false }]);
  const storagePolicies = await client.query("SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE '%own_agent_outputs'");
  assert.equal(storagePolicies.rowCount, 4, "Export storage must retain scoped CRUD policies");
  const ownership = await client.query("SELECT is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'organizations' AND column_name = 'owner_user_id'");
  assert.equal(ownership.rows[0].is_nullable, "NO");
  assert.match(ownership.rows[0].column_default, /auth.uid\(\)/);
  const checkpointVersions = await client.query("SELECT v FROM public.checkpoint_migrations ORDER BY v");
  assert.deepEqual(checkpointVersions.rows.map(row => row.v), [0, 1, 2, 3, 4]);
  await client.query("BEGIN");
  await client.query(`INSERT INTO public.checkpoints (thread_id, checkpoint_id, checkpoint)
    VALUES ('baseline-verification', 'one', '{"v":4}')`);
  const checkpoint = await client.query("SELECT checkpoint FROM public.checkpoints WHERE thread_id = 'baseline-verification'");
  assert.deepEqual(checkpoint.rows[0].checkpoint, { v: 4 });
  await client.query(`INSERT INTO public.skill_run_checkpoints (thread_id, next_node_id, state)
    VALUES ('baseline-verification', 'approval', '{"answer":null}')`);
  const skillCheckpoint = await client.query("SELECT next_node_id, state FROM public.skill_run_checkpoints WHERE thread_id = 'baseline-verification'");
  assert.deepEqual(skillCheckpoint.rows[0], { next_node_id: "approval", state: { answer: null } });
  await assert.rejects(client.query("INSERT INTO public.skill_run_checkpoints (thread_id, next_node_id, state) VALUES ('array-state', 'approval', '[]')"),
    /skill_run_checkpoints_state_check/);
  await client.query("ROLLBACK");
  console.log("Fresh live schema, runtime persistence, scoped storage and access grants verified.");
} finally {
  await client.end();
}

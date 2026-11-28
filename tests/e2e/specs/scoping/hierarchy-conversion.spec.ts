import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test, expect } from "../../fixtures";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";
import type { Client } from "pg";

test.use({ scopeMode: "isolated" });

const migrationDirectory = "supabase/migrations/";
const conversionFile = "20261013120000_projects_under_organizations.sql";
const retainedTables = ["agents", "skills", "tools", "mcp_servers", "agent_files", "file_chunks", "activity_log"];

// Recreate the deployed hierarchy from the actual migrations, in a run-owned
// schema. All DDL and fixtures roll back; public application data is untouched.
async function createLegacySchema(client: Client, schema: string) {
  const [extensions, resources, runtime, security, tags, references, conversion] = await Promise.all(
    ["20260930120000_live_extensions.sql", "20260930120001_live_resources.sql",
      "20260930120002_live_runtime.sql", "20260930120003_live_security.sql",
      "20261006120000_resource_tags.sql", "20261007150000_resource_reference_integrity.sql",
      conversionFile].map(file => readFile(migrationDirectory + file, "utf8")),
  );
  const inSchema = (sql: string) => sql
    .replaceAll('"public"."vector"', '"public_vector_type"')
    .replaceAll('"public"."vector_ip_ops"', '"public_vector_ops"')
    .replaceAll('"public".', `"${schema}".`)
    .replaceAll("public.", `${schema}.`)
    .replaceAll("SET search_path = public", `SET search_path = ${schema}, public`)
    .replaceAll('"public_vector_type"', '"public"."vector"')
    .replaceAll('"public_vector_ops"', '"public"."vector_ip_ops"');
  await client.query(`CREATE SCHEMA ${schema}; GRANT USAGE ON SCHEMA ${schema} TO authenticated, anon, service_role`);
  await client.query(inSchema(extensions.slice(extensions.indexOf('CREATE FUNCTION "public"."update_modified_column"'))));
  await client.query(`SET LOCAL search_path = ${schema}, public, extensions`);
  await client.query(inSchema(resources));
  await client.query(inSchema(runtime.slice(runtime.indexOf('CREATE TABLE "public"."activity_log"'))));
  const ownershipStart = security.indexOf('CREATE FUNCTION "public"."current_user_owns_organization"');
  const ownershipEnd = security.indexOf("DO $$", ownershipStart);
  await client.query(inSchema(security.slice(ownershipStart, ownershipEnd)));
  const policies = security.match(/CREATE POLICY "(?:\w+_owner_access|activity_log_owner_select|activity_log_owner_insert)"[\s\S]*?;/g);
  expect(policies).toHaveLength(11);
  for (const table of ["organizations", "workspaces", "projects", ...retainedTables]) {
    await client.query(`ALTER TABLE ${schema}.${table} ENABLE ROW LEVEL SECURITY;
      ALTER TABLE ${schema}.${table} FORCE ROW LEVEL SECURITY;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ${schema}.${table} TO authenticated`);
  }
  if (!policies) throw new Error("Legacy hierarchy policies were not found.");
  await client.query(inSchema(policies.join("\n")));
  await client.query(inSchema(tags));
  await client.query(inSchema(references));
  // The test owns the transaction so its schema and fixtures can roll back.
  // Keep the conversion body inside it without committing the test's setup.
  return inSchema(conversion.replace(/^BEGIN;$/m, "").replace(/^COMMIT;$/m, ""));
}

async function snapshot(client: Client, schema: string, table: string) {
  return (await client.query(`SELECT * FROM ${schema}.${table} ORDER BY id`)).rows;
}

test("conversion preserves projects, resources, audit history, and owner boundaries", async ({ scopeHierarchy }) => {
  const client = await connectResourceReferenceDatabase();
  const schema = `jes1106_${randomUUID().replaceAll("-", "")}`;
  try {
    await client.query("BEGIN");
    const conversion = await createLegacySchema(client, schema);
    const owner = (await client.query("SELECT owner_user_id FROM public.organizations WHERE id = $1", [scopeHierarchy.organization.id])).rows[0].owner_user_id as string;
    const orgId = randomUUID();
    const otherOrgId = randomUUID();
    const workspaceIds = [randomUUID(), randomUUID(), randomUUID()];
    const projectIds = [randomUUID(), randomUUID(), randomUUID()];
    await client.query(`INSERT INTO ${schema}.organizations (id, owner_user_id, name) VALUES ($1, $3, 'First'), ($2, $3, 'Second')`, [orgId, otherOrgId, owner]);
    for (let index = 0; index < projectIds.length; index++) {
      await client.query(`INSERT INTO ${schema}.workspaces (id, organization_id, name, description) VALUES ($1, $2, $3, 'Existing workspace')`, [workspaceIds[index], index === 2 ? otherOrgId : orgId, `Workspace ${index}`]);
      // Identically named projects in different Workspaces must not be merged.
      await client.query(`INSERT INTO ${schema}.projects (id, workspace_id, name, description, updated_at) VALUES ($1, $2, 'Same name', 'Existing project', '2026-01-01')`, [projectIds[index], workspaceIds[index]]);
    }
    const toolId = randomUUID();
    const serverId = randomUUID();
    const skillId = randomUUID();
    const agentId = randomUUID();
    const fileId = randomUUID();
    await client.query(`INSERT INTO ${schema}.tools (id, project_id, name, tags) VALUES ($1, $2, 'Tool', '{existing}')`, [toolId, projectIds[0]]);
    await client.query(`INSERT INTO ${schema}.mcp_servers (id, project_id, name, url, auth_type) VALUES ($1, $2, 'Server', 'https://example.com/mcp', 'none')`, [serverId, projectIds[0]]);
    await client.query(`INSERT INTO ${schema}.skills (id, project_id, name, orchestration) VALUES ($1, $2, 'Skill', $3)`, [skillId, projectIds[0], JSON.stringify({ nodes: [
      { type: "tool", data: { toolId } }, { type: "mcp_node", data: { serverId } },
    ] })]);
    await client.query(`INSERT INTO ${schema}.agents (id, project_id, name, skills) VALUES ($1, $2, 'Agent', $3)`, [agentId, projectIds[0], [skillId]]);
    await client.query(`INSERT INTO ${schema}.agent_files (id, agent_id, filename, usage_type, file_path) VALUES ($1, $2, 'knowledge.txt', 'reference', 'existing/path')`, [fileId, agentId]);
    await client.query(`INSERT INTO ${schema}.file_chunks (file_id, agent_id, content) VALUES ($1, $2, 'Existing knowledge')`, [fileId, agentId]);
    await client.query(`INSERT INTO ${schema}.activity_log (entity_type, entity_id, action, summary_json) VALUES ('workspace', $1, 'created', '{"original":true}')`, [workspaceIds[0]]);
    const beforeProjects = await snapshot(client, schema, "projects");
    const beforeResources = await Promise.all(retainedTables.map(table => snapshot(client, schema, table)));
    const grantsBefore = (await client.query(`SELECT proacl FROM pg_proc WHERE oid = '${schema}.current_user_owns_project(uuid)'::regprocedure`)).rows;

    await client.query(conversion);

    const expectedProjects = beforeProjects.map(({ workspace_id, ...project }) => ({
      ...project, organization_id: workspace_id === workspaceIds[2] ? otherOrgId : orgId,
    }));
    expect(await snapshot(client, schema, "projects")).toEqual(expectedProjects);
    for (let index = 0; index < retainedTables.length - 1; index++) {
      expect(await snapshot(client, schema, retainedTables[index])).toEqual(beforeResources[index]);
    }
    const auditBefore = beforeResources[retainedTables.length - 1][0];
    expect(await snapshot(client, schema, "activity_log")).toEqual([{
      ...auditBefore, entity_type: "organization", entity_id: orgId,
      summary_json: { original: true, former_workspace: { id: workspaceIds[0], name: "Workspace 0", description: "Existing workspace" } },
    }]);
    expect((await client.query("SELECT to_regclass($1) AS name", [`${schema}.workspaces`])).rows[0].name).toBeNull();
    expect((await client.query(`SELECT proacl FROM pg_proc WHERE oid = '${schema}.current_user_owns_project(uuid)'::regprocedure`)).rows).toEqual(grantsBefore);

    await client.query("SET LOCAL ROLE authenticated");
    await client.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [owner]);
    expect((await client.query(`SELECT id FROM ${schema}.projects`)).rowCount).toBe(3);
    for (const table of retainedTables) expect((await client.query(`SELECT id FROM ${schema}.${table}`)).rowCount).toBe(1);
    const newProjectId = randomUUID();
    await client.query(`INSERT INTO ${schema}.projects (id, organization_id, name) VALUES ($1, $2, 'New direct project')`, [newProjectId, orgId]);
    expect((await client.query(`UPDATE ${schema}.projects SET name = 'Renamed' WHERE id = $1 RETURNING id`, [newProjectId])).rowCount).toBe(1);
    expect((await client.query(`DELETE FROM ${schema}.projects WHERE id = $1 RETURNING id`, [newProjectId])).rowCount).toBe(1);

    await client.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [randomUUID()]);
    for (const table of ["organizations", "projects", ...retainedTables]) expect((await client.query(`SELECT id FROM ${schema}.${table}`)).rowCount).toBe(0);
    expect((await client.query(`UPDATE ${schema}.projects SET name = 'Forbidden' WHERE id = $1 RETURNING id`, [projectIds[0]])).rowCount).toBe(0);
    expect((await client.query(`DELETE FROM ${schema}.projects WHERE id = $1 RETURNING id`, [projectIds[0]])).rowCount).toBe(0);
    await client.query("SAVEPOINT forbidden_insert");
    await expect(client.query(`INSERT INTO ${schema}.projects (organization_id, name) VALUES ($1, 'Forbidden')`, [orgId])).rejects.toMatchObject({ code: "42501" });
    await client.query("ROLLBACK TO SAVEPOINT forbidden_insert");
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});

test("conversion fails atomically when a project has no resolvable Workspace", async () => {
  const client = await connectResourceReferenceDatabase();
  const schema = `jes1106_${randomUUID().replaceAll("-", "")}`;
  try {
    await client.query("BEGIN");
    const conversion = await createLegacySchema(client, schema);
    await client.query(`ALTER TABLE ${schema}.projects DROP CONSTRAINT projects_workspace_id_fkey`);
    const projectId = randomUUID();
    const workspaceId = randomUUID();
    await client.query(`INSERT INTO ${schema}.projects (id, workspace_id, name) VALUES ($1, $2, 'Orphan')`, [projectId, workspaceId]);
    await client.query("SAVEPOINT conversion");
    await expect(client.query(conversion)).rejects.toMatchObject({ code: "23502" });
    await client.query("ROLLBACK TO SAVEPOINT conversion");
    expect((await client.query(`SELECT id, workspace_id FROM ${schema}.projects`)).rows).toEqual([{ id: projectId, workspace_id: workspaceId }]);
    expect((await client.query("SELECT to_regclass($1) AS name", [`${schema}.workspaces`])).rows[0].name).not.toBeNull();
    expect((await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'projects' AND column_name = 'organization_id'", [schema])).rowCount).toBe(0);
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});

test("conversion refuses unexpected Workspace dependents without dropping them", async () => {
  const client = await connectResourceReferenceDatabase();
  const schema = `jes1106_${randomUUID().replaceAll("-", "")}`;
  try {
    await client.query("BEGIN");
    const conversion = await createLegacySchema(client, schema);
    await client.query(`CREATE TABLE ${schema}.unexpected_dependency (workspace_id uuid REFERENCES ${schema}.workspaces(id))`);
    await client.query("SAVEPOINT conversion");
    await expect(client.query(conversion)).rejects.toMatchObject({ code: "2BP01" });
    await client.query("ROLLBACK TO SAVEPOINT conversion");
    expect((await client.query("SELECT to_regclass($1) AS name", [`${schema}.unexpected_dependency`])).rows[0].name).not.toBeNull();
    expect((await client.query("SELECT to_regclass($1) AS name", [`${schema}.workspaces`])).rows[0].name).not.toBeNull();
    expect((await client.query("SELECT to_regprocedure($1) AS name", [`${schema}.current_user_owns_workspace(uuid)`])).rows[0].name).not.toBeNull();
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});

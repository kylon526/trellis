import { mock } from "node:test";
import { test, expect } from "../../fixtures";
import { McpClient } from "@/src/infrastructure/mcp/McpClient";
import type { MCPServerConfig } from "@/src/features/capabilities";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";

test.use({ scopeMode: "isolated" });

test("all MCP dispatch paths reject unsafe stored endpoints before reading credentials or sending requests", async () => {
  let resolved = false;
  const client = new McpClient({ id: "connection", project_id: "project", name: "Unsafe", url: "file:///tmp/mcp",
    auth_type: "none", custom_header_keys: [], status: "Active" }, {}, undefined, async () => {
    resolved = true; return { generation: 1, values: {} };
  });
  const fetch = mock.method(globalThis, "fetch", async () => { throw new Error("Must not dispatch"); });
  try {
    await expect(client.listTools()).rejects.toMatchObject({ code: "UNSAFE_MCP_TARGET" });
    await expect(client.callTool("lookup", {})).rejects.toMatchObject({ code: "UNSAFE_MCP_TARGET" });
    expect(resolved).toBe(false);
    expect(fetch.mock.callCount()).toBe(0);
  } finally { fetch.mock.restore(); }
});

test("each dispatch observes shared credential rotation and failed credentials can be replaced", async () => {
  const definition: MCPServerConfig = {
    id: "connection", project_id: "project", name: "Connection", url: "https://93.184.215.14/mcp",
    auth_type: "bearer", custom_header_keys: [], status: "Active",
  };
  let generation = 1;
  const resolver = async () => ({ generation, values: { auth_token: `test-secret-${generation}` } });
  const first = new McpClient(definition, {}, undefined, resolver);
  const second = new McpClient(structuredClone(definition), {}, undefined, resolver);
  const seen: string[] = [];
  const fetch = mock.method(globalThis, "fetch", async (_url: string, options?: RequestInit) => {
    const token = new Headers(options?.headers).get("Authorization")!;
    seen.push(token);
    return generation === 2 ? Response.json({ error: { message: token } }, { status: 401 })
      : Response.json({ jsonrpc: "2.0", id: "response", result: { tools: [] } });
  });
  try {
    expect((await first.listTools()).success).toBe(true);
    generation = 2;
    const failed = await second.listTools();
    expect(failed.success).toBe(false);
    expect(JSON.stringify(failed)).toContain("MCP_AUTH_FAILED");
    expect(JSON.stringify(failed)).not.toContain("test-secret");
    generation = 3;
    expect((await first.listTools()).success).toBe(true);
    expect((await second.listTools()).success).toBe(true);
    expect(seen).toEqual(["Bearer test-secret-1", "Bearer test-secret-2", "Bearer test-secret-3", "Bearer test-secret-3"]);
    expect(definition).not.toHaveProperty("auth_token");
  } finally { fetch.mock.restore(); }
});

test("credential replacement preserves the definition, encrypts secrets, and exposes only metadata", async ({ authenticatedPage: page, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  const created = await page.request.post("/api/mcp-servers", { data: {
    project_id: projectId, name: testData.buildNamespacedName("credential-rotation"), url: "https://example.com/mcp",
    auth_type: "bearer", auth_token: "test-only-initial-secret", custom_header_keys: [],
  } });
  expect(created.ok()).toBe(true);
  const { server } = await created.json();
  try {
    expect(server.has_auth_token).toBe(true);
    expect(server.credential_generation).toBe(1);
    expect(JSON.stringify(server)).not.toContain("test-only-initial-secret");
    const route = `/api/mcp-servers/${server.id}/credentials?projectId=${projectId}`;
    const invalid = await page.request.put(route, { data: { auth_token: "" } });
    expect(invalid.status()).toBe(400);
    const rotated = await page.request.put(route, { data: { auth_token: "test-only-replacement-secret" } });
    expect(await rotated.json()).toEqual({ generation: 2 });
    const saved = await testData.getMcpServer(projectId, server.id);
    expect(saved).toMatchObject({ id: server.id, url: server.url, auth_type: server.auth_type, credential_generation: 2 });
    expect(saved).not.toHaveProperty("auth_token");
    const database = await connectResourceReferenceDatabase();
    try {
      const secret = await database.query(`SELECT c.generation, v.secret FROM public.mcp_connection_credentials c
        JOIN vault.secrets v ON v.id = c.vault_secret_id WHERE c.connection_id = $1`, [server.id]);
      expect(Number(secret.rows[0].generation)).toBe(2);
      expect(secret.rows[0].secret).not.toContain("test-only-replacement-secret");
      const grants = await database.query(`SELECT
        has_table_privilege('authenticated', 'public.mcp_connection_credentials', 'SELECT') AS can_read,
        has_function_privilege('authenticated', 'public.read_mcp_connection_credentials(uuid,uuid)', 'EXECUTE') AS can_decrypt,
        has_column_privilege('authenticated','public.mcp_servers','credential_generation','UPDATE') AS can_forge_generation,
        has_column_privilege('authenticated','public.mcp_servers','has_auth_token','INSERT') AS can_forge_presence`);
      expect(grants.rows[0]).toEqual({ can_read: false, can_decrypt: false, can_forge_generation: false, can_forge_presence: false });
    } finally { await database.end(); }
  } finally {
    await page.request.delete(`/api/mcp-servers/${server.id}?projectId=${projectId}`);
  }
});

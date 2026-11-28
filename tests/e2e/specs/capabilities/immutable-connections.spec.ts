import { test, expect } from "../../fixtures";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";
import { normalizeMcpHeaders } from "@/src/features/capabilities/mcp-servers/definition";
import { extractMcpRuntimeHeaders, getMcpHeadersForServer } from "@/src/infrastructure/mcp/runtime-headers";
import type { MCPServerConfig } from "@/src/features/capabilities";

test.use({ scopeMode: "isolated" });

test("saved connection definitions reject structural changes through API and SQL", async ({ authenticatedPage: page, testData, scopeHierarchy }) => {
  const server = await testData.createNamespacedMcpServer("immutable");
  const projectId = scopeHierarchy.project.id;
  for (const change of [{ name: "Changed" }, { url: "https://example.com/different" },
    { health_url: "https://example.com/health" }, { auth_type: "bearer" },
    { custom_header_keys: [{ key: "X-Tenant", required: true }] }]) {
    const response = await page.request.post("/api/mcp-servers", { data: { ...server, ...change } });
    expect(response.status()).toBe(409);
    expect((await response.json()).error.code).toBe("MCP_CONNECTION_IMMUTABLE");
  }
  const database = await connectResourceReferenceDatabase();
  try {
    await expect(database.query("UPDATE public.mcp_servers SET url = $1 WHERE id = $2 AND project_id = $3",
      ["https://example.com/different", server.id, projectId])).rejects.toMatchObject({ code: "P2003" });
    const original = await testData.getMcpServer(projectId, server.id);
    expect(original.url).toBe(server.url);
    expect(original.name).toBe(server.name);
  } finally { await database.end(); }
});

test("declared header sources prevent caller overrides of fixed and credential values", () => {
  const server: MCPServerConfig = {
    id: "connection", project_id: "project", name: "Connection", url: "https://example.com/mcp",
    auth_type: "bearer", auth_token: "test-secret", status: "Active",
    custom_header_keys: normalizeMcpHeaders([
      { key: "X-Tenant", required: true },
      { key: "X-Mode", source: "fixed", value: "stable" },
      { key: "X-Shared", source: "credential", credential_key: "auth_token" },
    ]),
  };
  const supplied = new Headers({ "X-Tenant": "tenant", "X-Mode": "override", "X-Shared": "override", Authorization: "Bearer caller" });
  expect(extractMcpRuntimeHeaders(supplied, [server])).toEqual({ "X-Tenant": "tenant" });
  expect(getMcpHeadersForServer(server, { "X-Tenant": "tenant", "X-Mode": "override", "X-Shared": "override" }))
    .toEqual({ "X-Tenant": "tenant", "X-Mode": "stable", "X-Shared": "test-secret" });
  for (const headers of [[{ key: "Authorization" }], [{ key: "X-Test" }, { key: "x-test" }], [{ key: "X-Test", source: "fixed", value: "a\r\nb" }]]) {
    expect(() => normalizeMcpHeaders(headers)).toThrow();
  }
});

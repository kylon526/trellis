import { test, expect } from "@playwright/test";
import { DEFAULT_SKILL_CONFIG, type MCPManifestNode } from "@/src/features/authoring";
import { prepareSkillRelease } from "@/src/features/authoring/releases/skill-releases";
import type { WorkingSkill, SkillRelease } from "@/src/features/authoring/releases/types";
import { snapshotHash } from "@/src/features/authoring/releases/snapshot";
import { validateSkillRelease } from "@/src/features/execution/releases/resolve";
import type { MCPServerConfig } from "@/src/features/capabilities";
import { createMcpNode } from "@/src/features/execution/skills/runtime/nodes/mcp-node";

test("frozen MCP dispatch keeps captured schemas, skips discovery, and resolves each credential generation", async () => {
  // In-memory transports only: never connect to Supabase, a provider, or this IP.
  const originalFetch = globalThis.fetch;
  const previous = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY, anon: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY };
  const server: MCPServerConfig = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", project_id: "11111111-1111-4111-8111-111111111111",
    name: "Captured connection", url: "https://8.8.8.8/mcp", auth_type: "bearer", custom_header_keys: [], status: "Active" };
  const node: MCPManifestNode = { id: "remote", type: "mcp_node", position: { x: 100, y: 100 },
    data: { label: "Lookup", serverId: server.id, toolName: "lookup", input_mapping: { query: "query" }, output_mapping: { mcp_response: "remote_result" } } };
  const source: WorkingSkill = { ...structuredClone(DEFAULT_SKILL_CONFIG), id: "22222222-2222-4222-8222-222222222222", project_id: server.project_id,
    draft_revision: 1, next_release_version: 1, orchestration: { nodes: [DEFAULT_SKILL_CONFIG.orchestration!.nodes[0], node],
      edges: [{ id: "run", source: "trigger", target: node.id }], viewport: { x: 0, y: 0, zoom: 1 } } };
  const prepared = await prepareSkillRelease(source, [server], async () => [{ name: "lookup",
    inputSchema: { type: "object", properties: { query: { type: "string" } } },
    outputSchema: { type: "object", properties: { result: { type: "string" } }, required: ["result"] } }]);
  let generation = 1;
  let invalidOutput = false;
  const tokens: string[] = [];
  const methods: string[] = [];
  const argumentsSeen: unknown[] = [];
  let credentialReads = 0;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only-no-network";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-only-no-network";
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.endsWith("/rest/v1/rpc/read_mcp_connection_credentials")) {
      credentialReads++;
      return Response.json({ enabled: true, generation, values: { auth_token: `generation-${generation}` } });
    }
    if (url === server.url) {
      const request = JSON.parse(String(init?.body));
      methods.push(request.method);
      tokens.push(new Headers(init?.headers).get("Authorization") || "");
      argumentsSeen.push(request.params.arguments);
      return Response.json({ jsonrpc: "2.0", id: request.id, result: { structuredContent: { result: invalidOutput ? 123 : "captured output" } } });
    }
    throw new Error("Unexpected outbound request in frozen MCP fixture.");
  };
  try {
    const execute = createMcpNode(node, { manifest: prepared.manifest, frozenManifest: prepared.manifest,
      runtimeMcpServers: { [server.id]: server }, runtimeMcpHeaders: {}, connectionHeaders: {},
      edges: [], getLabel: id => id, globalPersona: "" });
    expect(await execute({ query: "first" })).toEqual({ remote_result: { result: "captured output" } });
    generation = 2;
    expect(await execute({ query: "second" })).toEqual({ remote_result: { result: "captured output" } });
    expect(tokens).toEqual(["Bearer generation-1", "Bearer generation-2"]);
    expect(methods).toEqual(["tools/call", "tools/call"]);
    expect(argumentsSeen).toEqual([{ query: "first" }, { query: "second" }]);
    expect(credentialReads).toBe(2);
    invalidOutput = true;
    await expect(execute({ query: "third" })).rejects.toMatchObject({ code: "MCP_CONTRACT_MISMATCH" });
    await expect(execute({ query: 42 })).rejects.toMatchObject({ code: "MCP_CONTRACT_MISMATCH" });
    expect(credentialReads).toBe(3); // Invalid captured inputs fail before dispatch.
    expect(JSON.stringify(prepared)).not.toContain("generation-");
    const unsupported = structuredClone(prepared.manifest);
    unsupported.mcp_actions.remote.output_schema = { type: "object", if: { required: ["result"] }, then: { properties: { result: { type: "string" } } } };
    const release: SkillRelease = { id: "33333333-3333-4333-8333-333333333333", skill_id: source.id, project_id: server.project_id,
      version: 1, source_revision: 1, snapshot_schema_version: 1, compiler_contract_version: 1,
      source_json: prepared.source, execution_manifest_json: unsupported,
      content_hash: snapshotHash({ source_json: prepared.source, execution_manifest_json: unsupported }),
      created_at: "2026-10-20T00:00:00Z", created_by: "44444444-4444-4444-8444-444444444444", changelog: "", release_notes: "" };
    expect(() => validateSkillRelease(release)).toThrow(/captured MCP schema is unsupported/);
    expect(credentialReads).toBe(3);
  } finally {
    globalThis.fetch = originalFetch;
    if (previous.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = previous.url;
    if (previous.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = previous.key;
    if (previous.anon === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY; else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previous.anon;
  }
});

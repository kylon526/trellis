import { mock } from "node:test";
import { test, expect } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MCPServerConfig } from "@/src/features/capabilities";
import {
  getMcpServerById,
  getMcpServerConfigById,
  listMcpServers,
} from "@/src/features/capabilities/mcp-servers/service";

const server: MCPServerConfig = {
  id: "server", project_id: "project", name: "Server",
  url: "https://93.184.215.14/mcp", health_url: "https://93.184.215.14/health",
  auth_type: "bearer", has_auth_token: true, credential_generation: 1, custom_header_keys: [], status: "Active",
};

function database(config = server) {
  const filters: Array<[string, string]> = [];
  const query = {
    select: () => query,
    eq: (key: string, value: string) => { filters.push([key, value]); return query; },
    order: async () => ({ data: [config], error: null }),
    single: async () => filters.every(([key, value]) => config[key as keyof MCPServerConfig] === value)
      ? { data: config, error: null }
      : { data: null, error: { code: "PGRST116" } },
  };
  const client = { from: (table: string) => { expect(table).toBe("mcp_servers"); return query; } } as unknown as SupabaseClient;
  return { client, filters };
}

test("MCP configuration reads never probe health and public reads omit credentials", async () => {
  const probe = mock.method(globalThis, "fetch", async () => { throw new Error("Unexpected health request"); });
  try {
    const list = database();
    const [listed] = await listMcpServers(server.project_id, list.client);
    expect(list.filters).toContainEqual(["project_id", server.project_id]);
    const detail = database();
    const loaded = await getMcpServerById(server.id, server.project_id, detail.client);
    expect(detail.filters).toEqual([["id", server.id], ["project_id", server.project_id]]);
    const execution = await getMcpServerConfigById(server.id, server.project_id, database().client);
    expect(execution).not.toHaveProperty("auth_token");
    for (const config of [listed, loaded]) {
      expect(config.status).toBe("Active");
      expect(config.has_auth_token).toBe(true);
      expect(config).not.toHaveProperty("auth_token");
    }
    expect(probe.mock.callCount()).toBe(0);
  } finally {
    probe.mock.restore();
  }
});

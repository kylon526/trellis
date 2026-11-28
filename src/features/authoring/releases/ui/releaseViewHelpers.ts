import type { MCPServerConfig, McpToolDefinition } from "@/src/features/capabilities";
import type { SkillRelease } from "../types";

export function releaseMessage(value: unknown, fallback: string): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "message" in value && typeof value.message === "string") return value.message;
  return fallback;
}

/**
 * Rebuilds the connection and action definitions captured by a Skill release so
 * read-only views render frozen schemas without live MCP discovery.
 */
export function capturedSkillConnections(release: SkillRelease) {
  const manifest = release.execution_manifest_json;
  const servers: MCPServerConfig[] = Object.values(manifest.connection_definitions)
    .map(server => ({ ...server, health_url: server.health_url ?? undefined, status: "Active" }));
  const actions: Record<string, McpToolDefinition[]> = Object.fromEntries(servers.map(server => [server.id, []]));
  for (const action of Object.values(manifest.mcp_actions)) {
    (actions[action.connection_id] ??= []).push({ name: action.action_name, inputSchema: action.input_schema, outputSchema: action.output_schema });
  }
  return { servers, actions };
}

export function releasePlaygroundHref(playgroundHref: string, kind: "skill" | "agent", resourceId: string, releaseId: string) {
  return `${playgroundHref}?${new URLSearchParams({ kind, id: resourceId, release: releaseId, editor: resourceId })}`;
}

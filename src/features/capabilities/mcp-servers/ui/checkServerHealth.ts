import type { MCPServerPublicConfig } from "../../types";

export async function checkServerHealth(
  server: MCPServerPublicConfig,
  signal: AbortSignal
): Promise<MCPServerPublicConfig["status"]> {
  if (server.status === "Inactive" || !server.health_url) return server.status;

  const response = await fetch(
    `/api/mcp-servers/${server.id}/health?projectId=${server.project_id}`,
    { method: "POST", signal }
  );
  if (!response.ok) throw new Error("Failed to check MCP server health.");

  const { status } = await response.json();
  if (status !== "Active" && status !== "Inactive" && status !== "Error") {
    throw new Error("Invalid MCP server health status.");
  }
  return status;
}

import { createAdminClient } from "@/src/infrastructure/supabase/admin";
import { CapabilityServiceError } from "@/src/features/capabilities/errors";

export type McpCredentialBundle = { generation: number; values: Record<string, string> };
export type McpCredentialResolver = () => Promise<McpCredentialBundle | null>;

// Call only after resolving an authorized Project-local connection. Never cache
// this result: each dispatch, including a resumed workflow, observes rotation.
export async function resolveMcpCredentials(connectionId: string, projectId: string): Promise<McpCredentialBundle | null> {
  const { data, error } = await createAdminClient().rpc("read_mcp_connection_credentials", {
    p_connection_id: connectionId, p_project_id: projectId,
  });
  if (error || !data) throw new CapabilityServiceError("CREDENTIALS_UNAVAILABLE", 503, "Connection credentials are temporarily unavailable.");
  if (data?.enabled === false) throw new CapabilityServiceError("CONNECTION_DISABLED", 503, "This connection is disabled.");
  return data as McpCredentialBundle | null;
}

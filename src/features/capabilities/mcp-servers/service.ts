import { assertResourceDeletable, throwResourceDeletionConflict } from "@/src/features/resources/server";
import { randomUUID } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  MCPServerConfig,
  MCPServerPublicConfig,
} from "../types";
import { CapabilityServiceError } from "../errors";
import { mcpDefinition, normalizeMcpHeaders } from "./definition";
import {
  assertSafeMcpUrl,
  getMcpPrivateNetworkOverrideEnvVar,
} from "@/src/infrastructure/mcp/security";

function normalizeProjectId(projectId: string) {
  const normalizedProjectId = projectId.trim();
  if (!normalizedProjectId) {
    throw new CapabilityServiceError(
      "MISSING_PROJECT_ID",
      400,
      "projectId is required."
    );
  }

  return normalizedProjectId;
}

function assertServerPayload(
  payload: unknown
): asserts payload is Record<string, unknown> {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new CapabilityServiceError(
      "INVALID_MCP_SERVER_PAYLOAD",
      400,
      "MCP server payload must be a JSON object."
    );
  }
}

function normalizeMcpServerStatus(
  value: unknown
): "Active" | "Inactive" | "Error" {
  if (value === "Inactive") return "Inactive";
  if (value === "Error") return "Error";
  return "Active";
}

export async function checkMcpServerHealth(
  id: string,
  projectId: string,
  supabase: SupabaseClient
): Promise<MCPServerConfig["status"]> {
  const server = await getMcpServerConfigById(id, projectId, supabase);
  const status = normalizeMcpServerStatus(server.status);

  if (status === "Inactive" || !server.health_url) {
    return status;
  }

  try {
    await assertSafeMcpUrl(server.health_url, "MCP health check URL");
    const response = await fetch(server.health_url, {
      method: "GET",
      // Do not follow redirects after validation; a public URL must not be able
      // to bounce the server to a private target.
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });

    return response.ok ? "Active" : "Error";
  } catch {
    return "Error";
  }
}

function toPublicMcpServerConfig(
  server: MCPServerConfig
): MCPServerPublicConfig {
  return {
    id: server.id,
    project_id: server.project_id,
    name: server.name,
    url: server.url,
    health_url: server.health_url,
    auth_type: server.auth_type,
    custom_header_keys: normalizeMcpHeaders(server.custom_header_keys),
    status: normalizeMcpServerStatus(server.status),
    has_auth_token: server.has_auth_token ?? false,
    credential_generation: server.credential_generation ?? 0,
  };
}

export async function listMcpServers(
  projectId: string,
  supabase: SupabaseClient
): Promise<MCPServerPublicConfig[]> {
  const normalizedProjectId = normalizeProjectId(projectId);
  const { data, error } = await supabase
    .from("mcp_servers")
    .select("*")
    .eq("project_id", normalizedProjectId)
    .order("name", { ascending: true });

  if (error) {
    throw new CapabilityServiceError(
      "MCP_SERVER_LIST_FAILED",
      500,
      "Failed to load MCP servers.",
      { cause: error.message, projectId: normalizedProjectId }
    );
  }

  return ((data ?? []) as MCPServerConfig[]).map(toPublicMcpServerConfig);
}

export async function getMcpServerById(
  id: string,
  projectId: string,
  supabase: SupabaseClient
): Promise<MCPServerPublicConfig> {
  return toPublicMcpServerConfig(
    await getMcpServerConfigById(id, projectId, supabase)
  );
}

export async function getMcpServerConfigById(
  id: string,
  projectId: string,
  supabase: SupabaseClient
): Promise<MCPServerConfig> {
  const normalizedProjectId = normalizeProjectId(projectId);
  const normalizedId = id.trim();

  if (!normalizedId) {
    throw new CapabilityServiceError(
      "MISSING_MCP_SERVER_ID",
      400,
      "MCP server id is required."
    );
  }

  const { data, error } = await supabase
    .from("mcp_servers")
    .select("*")
    .eq("id", normalizedId)
    .eq("project_id", normalizedProjectId)
    .single();

  if (error) {
    if (error.code === "PGRST116") {
      throw new CapabilityServiceError(
        "MCP_SERVER_NOT_FOUND",
        404,
        "MCP server not found.",
        { id: normalizedId, projectId: normalizedProjectId }
      );
    }

    throw new CapabilityServiceError(
      "MCP_SERVER_GET_FAILED",
      500,
      "Failed to load MCP server.",
      { cause: error.message, id: normalizedId, projectId: normalizedProjectId }
    );
  }

  return data as MCPServerConfig;
}

export async function saveMcpServer(
  payload: unknown,
  supabase: SupabaseClient
): Promise<MCPServerPublicConfig> {
  assertServerPayload(payload);

  const normalizedId =
    typeof payload.id === "string" && payload.id.trim().length > 0
      ? payload.id.trim()
      : randomUUID();
  const normalizedProjectId = normalizeProjectId(
    typeof payload.project_id === "string" ? payload.project_id : ""
  );
  const normalizedUrl =
    typeof payload.url === "string" ? payload.url.trim() : "";
  const normalizedHealthUrl =
    typeof payload.health_url === "string" ? payload.health_url.trim() : "";
  const normalizedAuthType =
    payload.auth_type === "api_key" || payload.auth_type === "bearer"
      ? payload.auth_type
      : "none";
  const incomingAuthToken =
    typeof payload.auth_token === "string"
      ? payload.auth_token.trim()
      : undefined;
  const normalizedCustomHeaderKeys = normalizeMcpHeaders(
    payload.custom_header_keys
  );

  const { data: existingServer, error: existingServerError } = await supabase
    .from("mcp_servers")
    .select("*")
    .eq("id", normalizedId)
    .eq("project_id", normalizedProjectId)
    .maybeSingle();

  if (existingServerError) {
    throw new CapabilityServiceError(
      "MCP_SERVER_READ_FAILED",
      500,
      "Failed to load existing MCP server.",
      {
        cause: existingServerError.message,
        id: normalizedId,
        projectId: normalizedProjectId,
      }
    );
  }

  if (payload.auth_type !== undefined && !["none", "api_key", "bearer"].includes(String(payload.auth_type))) {
    throw new CapabilityServiceError("INVALID_MCP_AUTH_TYPE", 400, "Unsupported authentication scheme.");
  }
  const nextDefinition = mcpDefinition({
    ...existingServer, ...payload, id: normalizedId, project_id: normalizedProjectId,
    name: typeof payload.name === "string" ? payload.name.trim() : existingServer?.name || "",
    url: payload.url === undefined ? existingServer?.url || "" : normalizedUrl,
    health_url: payload.health_url === undefined ? existingServer?.health_url : normalizedHealthUrl,
    auth_type: payload.auth_type === undefined ? existingServer?.auth_type || "none" : normalizedAuthType,
    custom_header_keys: payload.custom_header_keys === undefined ? existingServer?.custom_header_keys || [] : normalizedCustomHeaderKeys,
  } as MCPServerConfig);
  if (!nextDefinition.name) throw new CapabilityServiceError("MCP_SERVER_NAME_REQUIRED", 400, "Server name is required.");
  if (existingServer && JSON.stringify(mcpDefinition(existingServer as MCPServerConfig)) !== JSON.stringify(nextDefinition)) {
    throw new CapabilityServiceError("MCP_CONNECTION_IMMUTABLE", 409, "Connection configuration is immutable. Create a new connection for structural changes.");
  }

  if (!nextDefinition.url) {
    throw new CapabilityServiceError(
      "MCP_SERVER_URL_REQUIRED",
      400,
      "Server URL is required."
    );
  }

  const assertSafeTarget = async (
    targetUrl: string,
    label: string,
    field: "url" | "health_url"
  ) => {
    try {
      await assertSafeMcpUrl(targetUrl, label);
    } catch (error) {
      throw new CapabilityServiceError(
        "UNSAFE_MCP_TARGET",
        400,
        error instanceof Error ? error.message : "Unsafe MCP target URL.",
        {
          field,
          override_env: getMcpPrivateNetworkOverrideEnvVar(),
        }
      );
    }
  };

  await assertSafeTarget(nextDefinition.url, "MCP server URL", "url");
  if (nextDefinition.health_url) {
    await assertSafeTarget(
      nextDefinition.health_url,
      "MCP health check URL",
      "health_url"
    );
  }

  const credentials = payload.credentials ?? (incomingAuthToken ? { auth_token: incomingAuthToken } : undefined);
  if (credentials !== undefined) validateMcpCredentials(credentials, nextDefinition as MCPServerConfig);
  const nextStatus = normalizeMcpServerStatus(
    payload.status ?? existingServer?.status
  );

  const record: Record<string, unknown> = {
    ...nextDefinition,
    status: nextStatus,
  };

  const { data, error } = await supabase.rpc("save_mcp_connection", {
    p_definition: record, p_credentials: credentials ?? null,
  });

  if (error) {
    if (error.code === "P2003") throw new CapabilityServiceError("MCP_CONNECTION_IMMUTABLE", 409, "Connection configuration is immutable. Create a new connection for structural changes.");
    throw new CapabilityServiceError(
      "MCP_SERVER_SAVE_FAILED",
      500,
      "Failed to save MCP server.",
      { cause: error.message, id: normalizedId, projectId: normalizedProjectId }
    );
  }

  return toPublicMcpServerConfig(data as MCPServerConfig);
}

function validateMcpCredentials(payload: unknown, server: MCPServerConfig): asserts payload is Record<string, string> {
  const allowed = new Set(server.auth_type === "none" ? [] : ["auth_token"]);
  const required = new Set(allowed);
  for (const header of server.custom_header_keys) {
    if (header.source === "credential" && header.credential_key) {
      allowed.add(header.credential_key);
      if (header.required) required.add(header.credential_key);
    }
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)
    || !Object.keys(payload).length
    || Object.entries(payload).some(([key, value]) => !allowed.has(key) || typeof value !== "string" || !value.trim() || /[\r\n]/.test(value))
    || [...required].some(key => !(key in payload))) {
    throw new CapabilityServiceError("INVALID_MCP_CREDENTIALS", 400, "Supply the declared credential fields as non-empty secret values.");
  }
}

export async function rotateMcpCredentials(id: string, projectId: string, payload: unknown, supabase: SupabaseClient) {
  const server = await getMcpServerConfigById(id, projectId, supabase);
  validateMcpCredentials(payload, server);
  const { data, error } = await supabase.rpc("rotate_mcp_connection_credentials", {
    p_connection_id: id, p_project_id: projectId, p_payload: payload,
  });
  if (error) throw new CapabilityServiceError("CREDENTIAL_ROTATION_FAILED", 503, "Could not replace connection credentials. Try again.");
  return { generation: data as number };
}

export async function deleteMcpServerById(
  id: string,
  projectId: string,
  supabase: SupabaseClient
): Promise<void> {
  const normalizedProjectId = normalizeProjectId(projectId);
  const normalizedId = id.trim();

  if (!normalizedId) {
    throw new CapabilityServiceError(
      "MISSING_MCP_SERVER_ID",
      400,
      "MCP server id is required."
    );
  }

  await assertResourceDeletable(supabase, normalizedProjectId, "mcp-server", normalizedId);

  const { data, error } = await supabase
    .from("mcp_servers")
    .delete()
    .eq("id", normalizedId)
    .eq("project_id", normalizedProjectId)
    .select("id")
    .maybeSingle();

  if (error) {
    throwResourceDeletionConflict(error, normalizedProjectId, "skills");
    throw new CapabilityServiceError(
      "MCP_SERVER_DELETE_FAILED",
      500,
      "Failed to delete MCP server.",
      { cause: error.message, id: normalizedId, projectId: normalizedProjectId }
    );
  }

  if (!data) {
    throw new CapabilityServiceError(
      "MCP_SERVER_NOT_FOUND",
      404,
      "MCP server not found.",
      { id: normalizedId, projectId: normalizedProjectId }
    );
  }
}

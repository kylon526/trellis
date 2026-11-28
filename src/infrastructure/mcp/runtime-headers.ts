import type { MCPServerConfig } from "@/src/features/capabilities";

export type McpRuntimeHeaders = Record<string, string>;

export class MissingMcpHeadersError extends Error {
  readonly status = 400;
  readonly code = "MCP_REQUIRED_HEADERS_MISSING";
  readonly missingHeaders: string[];
  readonly serverId: string;
  readonly serverName: string;

  constructor(
    server: Pick<MCPServerConfig, "id" | "name">,
    missingHeaders: string[]
  ) {
    super(
      `Missing required MCP header${
        missingHeaders.length === 1 ? "" : "s"
      }: ${missingHeaders.join(", ")}`
    );
    this.name = "MissingMcpHeadersError";
    this.missingHeaders = missingHeaders;
    this.serverId = server.id;
    this.serverName = server.name;
  }
}

const getCustomHeaderKeys = (servers: MCPServerConfig[]) => {
  const keysByLowercase = new Map<string, string>();

  servers.forEach((server) => {
    (server.custom_header_keys || []).forEach((header) => {
      if (header.source && header.source !== "runtime") return;
      const key = header.key.trim();
      if (!key) return;
      keysByLowercase.set(key.toLowerCase(), key);
    });
  });

  return keysByLowercase;
};

export function extractMcpRuntimeHeaders(
  requestHeaders: Headers,
  servers: MCPServerConfig[]
): McpRuntimeHeaders {
  const allowedKeys = getCustomHeaderKeys(servers);
  const runtimeHeaders: McpRuntimeHeaders = {};

  requestHeaders.forEach((value, key) => {
    const configuredKey = allowedKeys.get(key.toLowerCase());
    if (!configuredKey || !value.trim()) return;
    runtimeHeaders[configuredKey] = value;
  });

  return runtimeHeaders;
}

export function assertRequiredMcpHeaders(
  server: MCPServerConfig,
  runtimeHeaders: McpRuntimeHeaders
) {
  const providedHeaders = new Map(
    Object.entries(runtimeHeaders).map(([key, value]) => [
      key.toLowerCase(),
      value.trim(),
    ])
  );
  const missingHeaders = (server.custom_header_keys || [])
    .filter((header) => header.required && (!header.source || header.source === "runtime"))
    .map((header) => header.key.trim())
    .filter((key) => key && !providedHeaders.get(key.toLowerCase()));

  if (missingHeaders.length > 0) {
    throw new MissingMcpHeadersError(server, missingHeaders);
  }
}

export function getMcpHeadersForServer(
  server: MCPServerConfig,
  runtimeHeaders: McpRuntimeHeaders,
  credentials: Record<string, string> = { auth_token: server.auth_token || "" }
): McpRuntimeHeaders {
  const runtimeHeadersByLowercase = new Map(
    Object.entries(runtimeHeaders).map(([key, value]) => [
      key.toLowerCase(),
      value,
    ])
  );
  const headers: McpRuntimeHeaders = {};

  (server.custom_header_keys || []).forEach((header) => {
    const key = header.key.trim();
    if (header.source === "fixed") {
      if (header.value !== undefined) headers[key] = header.value;
      return;
    }
    if (header.source === "credential") {
      const value = credentials[header.credential_key || ""];
      if (value) headers[key] = value;
      return;
    }
    const value = runtimeHeadersByLowercase.get(key.toLowerCase());
    if (key && value?.trim()) {
      headers[key] = value;
    }
  });

  return headers;
}

export function toMcpErrorPayload(error: MissingMcpHeadersError) {
  return {
    error: error.message,
    code: error.code,
    missing_headers: error.missingHeaders,
    server_id: error.serverId,
    server_name: error.serverName,
  };
}

export function isMissingMcpHeadersError(
  error: unknown
): error is MissingMcpHeadersError {
  return error instanceof MissingMcpHeadersError;
}

import type { MCPServerConfig, MCPServerCustomHeaderKey } from "../types";
import { CapabilityServiceError } from "../errors";

const RESERVED_HEADERS = new Set([
  "authorization", "proxy-authorization", "x-api-key", "cookie", "set-cookie",
  "host", "content-type", "content-length", "accept", "connection", "transfer-encoding",
]);

export function normalizeMcpHeaders(value: unknown): MCPServerCustomHeaderKey[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new CapabilityServiceError("INVALID_MCP_HEADERS", 400, "Header definitions must be an array.");
  const seen = new Set<string>();
  return value.map((item: unknown) => {
    if (!item || typeof item !== "object" || !("key" in item) || typeof item.key !== "string") {
      throw new CapabilityServiceError("INVALID_MCP_HEADERS", 400, "Each header needs a name.");
    }
    const key = item.key.trim();
    const lower = key.toLowerCase();
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(key) || RESERVED_HEADERS.has(lower) || seen.has(lower)) {
      throw new CapabilityServiceError("INVALID_MCP_HEADERS", 400, "Header names must be valid, unique, and cannot override authentication or transport headers.");
    }
    seen.add(lower);
    const source = "source" in item && item.source !== undefined ? item.source : "runtime";
    if (source !== "runtime" && source !== "fixed" && source !== "credential") {
      throw new CapabilityServiceError("INVALID_MCP_HEADERS", 400, "Choose a runtime, fixed, or credential header source.");
    }
    const header: MCPServerCustomHeaderKey = { key, required: !("required" in item) || item.required !== false, source };
    if (source === "fixed") {
      if (!("value" in item) || typeof item.value !== "string" || /[\r\n]/.test(item.value)) {
        throw new CapabilityServiceError("INVALID_MCP_HEADERS", 400, "Fixed headers need a non-secret value without line breaks.");
      }
      header.value = item.value;
    } else if (source === "credential") {
      if (!("credential_key" in item) || typeof item.credential_key !== "string" || !/^[a-z][a-z0-9_]*$/i.test(item.credential_key)) {
        throw new CapabilityServiceError("INVALID_MCP_HEADERS", 400, "Credential headers need a credential field name.");
      }
      header.credential_key = item.credential_key;
    }
    return header;
  });
}

export function mcpDefinition(server: MCPServerConfig) {
  return {
    id: server.id, project_id: server.project_id, name: server.name.trim(),
    url: server.url.trim(), health_url: server.health_url?.trim() || null,
    auth_type: server.auth_type,
    custom_header_keys: normalizeMcpHeaders(server.custom_header_keys),
  };
}

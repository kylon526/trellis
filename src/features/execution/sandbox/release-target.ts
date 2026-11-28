import type { MCPServerConfig } from "@/src/features/capabilities";
import type { RuntimeMcpHeaderInput, RuntimeMcpHeaderValues } from "./ui/mcp-runtime-headers";

export type ReleaseTestTarget = { endpoint: string; connections: MCPServerConfig[] };
export function releaseHeaderInputs(target: ReleaseTestTarget): RuntimeMcpHeaderInput[] {
  const inputs = new Map<string, RuntimeMcpHeaderInput>();
  for (const server of target.connections) {
    for (const header of server.custom_header_keys.filter(header => header.source === "runtime")) {
      const identity = `${server.id}:${header.key.toLowerCase()}`;
      const existing = inputs.get(identity);
      if (existing) existing.required ||= header.required;
      else inputs.set(identity, {
        key: `${server.id}:${header.key}`, label: `${server.name} · ${header.key}`, required: header.required,
      });
    }
  }
  return [...inputs.values()];
}
export function releaseConnectionHeaders(target: ReleaseTestTarget, values: RuntimeMcpHeaderValues) {
  const headers: Record<string, Record<string, string>> = {};
  for (const input of releaseHeaderInputs(target)) {
    const separator = input.key.indexOf(":");
    const id = input.key.slice(0, separator);
    const name = input.key.slice(separator + 1);
    const value = values[input.key];
    headers[id] ??= {};
    if (value?.trim()) headers[id][name] = value;
  }
  return headers;
}

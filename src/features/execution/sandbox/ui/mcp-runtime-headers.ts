import type { AgentConfig, SkillConfig } from "@/src/features/authoring";
import type { MCPServerConfig } from "@/src/features/capabilities";

export type RuntimeMcpHeaderInput = {
  key: string;
  label?: string;
  required: boolean;
};

export type RuntimeMcpHeaderValues = Record<string, string>;

type NodeWithCustomMcpHeaders = {
  data?: {
    custom_mcp_headers?: unknown;
    serverId?: unknown;
  };
};

const addUnknownHeaderInputs = (
  inputsByKey: Map<string, RuntimeMcpHeaderInput>,
  headers: unknown[]
) => {
  headers.forEach((header) => {
    if (!header || typeof header !== "object") return;
    if ("source" in header && header.source && header.source !== "runtime") return;

    const key =
      "key" in header && typeof header.key === "string" ? header.key : "";
    const required =
      "required" in header && typeof header.required === "boolean"
        ? header.required
        : true;

    addHeaderInput(inputsByKey, key, required);
  });
};

const addHeaderInput = (
  inputsByKey: Map<string, RuntimeMcpHeaderInput>,
  key: string,
  required: boolean
) => {
  const normalizedKey = key.trim();
  if (!normalizedKey) return;

  const mapKey = normalizedKey.toLowerCase();
  const existing = inputsByKey.get(mapKey);

  inputsByKey.set(mapKey, {
    key: existing?.key || normalizedKey,
    required: existing ? existing.required || required : required,
  });
};

export function getSkillMcpHeaderInputs(
  skill: Pick<SkillConfig, "orchestration"> | null | undefined,
  servers: Array<Pick<MCPServerConfig, "id" | "custom_header_keys">> = []
): RuntimeMcpHeaderInput[] {
  const inputsByKey = new Map<string, RuntimeMcpHeaderInput>();
  const serversById = new Map(servers.map((server) => [server.id, server]));
  const nodes = Array.isArray(skill?.orchestration?.nodes)
    ? (skill.orchestration.nodes as NodeWithCustomMcpHeaders[])
    : [];

  nodes.forEach((node) => {
    const serverId =
      typeof node.data?.serverId === "string" ? node.data.serverId : "";
    const server = serverId ? serversById.get(serverId) : undefined;

    if (servers.length > 0) {
      if (server) {
        addUnknownHeaderInputs(inputsByKey, server.custom_header_keys || []);
      }
      return;
    }

    const headers = Array.isArray(node.data?.custom_mcp_headers)
      ? node.data.custom_mcp_headers
      : [];

    addUnknownHeaderInputs(inputsByKey, headers);
  });

  return Array.from(inputsByKey.values()).sort((a, b) =>
    a.key.localeCompare(b.key)
  );
}

export function getSkillsMcpHeaderInputs(
  skills: Array<Pick<SkillConfig, "orchestration">>,
  servers: Array<Pick<MCPServerConfig, "id" | "custom_header_keys">> = []
): RuntimeMcpHeaderInput[] {
  const inputsByKey = new Map<string, RuntimeMcpHeaderInput>();

  skills.forEach((skill) => {
    getSkillMcpHeaderInputs(skill, servers).forEach((header) => {
      addHeaderInput(inputsByKey, header.key, header.required);
    });
  });

  return Array.from(inputsByKey.values()).sort((a, b) =>
    a.key.localeCompare(b.key)
  );
}

export function getAssignedSkillIds(config: AgentConfig) {
  return new Set(config.skills || []);
}

export function buildMcpRuntimeRequestHeaders(
  values: RuntimeMcpHeaderValues
) {
  return Object.fromEntries(
    Object.entries(values)
      .map(([key, value]) => [key.trim(), value.trim()])
      .filter(([key, value]) => key && value)
  );
}

export function reconcileMcpRuntimeHeaderValues(
  previousValues: RuntimeMcpHeaderValues,
  inputs: RuntimeMcpHeaderInput[]
) {
  const values: RuntimeMcpHeaderValues = {};

  inputs.forEach((input) => {
    const previousEntry = Object.entries(previousValues).find(
      ([key]) => key.toLowerCase() === input.key.toLowerCase()
    );

    values[input.key] = previousEntry?.[1] || "";
  });

  return values;
}

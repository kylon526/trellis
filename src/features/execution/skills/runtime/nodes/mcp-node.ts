import { McpClient, type JsonValue } from "@/src/infrastructure/mcp/McpClient";
import { logMcpNode } from "@/src/infrastructure/mcp/logging";
import { resolveMcpCredentials } from "@/src/infrastructure/mcp/credentials";
import { fromJSONSchema } from "zod";
import { ReleaseError } from "@/src/features/authoring/releases";
import {
  completeExecutionScope,
  spawnExecutionScope,
} from "@/src/infrastructure/persistence/execution-lineage";
import { getNonNullableMcpSchema, type McpJsonSchema, type MCPServerConfig } from "@/src/features/capabilities";
import type { NodeInputMapping } from "@/src/features/authoring";
import { ManifestNode, NodeContext, GraphState } from "../types";
import { resolveNodeInputMapping } from "../input-mapping";

type McpToolSchema = {
  properties: Record<string, unknown>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const toJsonValue = (value: unknown): JsonValue => value as JsonValue;

const getToolList = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  if (isRecord(value) && Array.isArray(value.tools)) return value.tools;
  return [];
};

const getToolSchema = async (
  client: McpClient,
  toolName: string
): Promise<McpToolSchema | null> => {
  const toolsResult = await client.listTools();
  if (!toolsResult.success) return null;

  const toolDefinition = getToolList(toolsResult.data).find(
    (tool) => isRecord(tool) && tool.name === toolName
  );

  if (!isRecord(toolDefinition)) return null;

  const schema = toolDefinition.inputSchema || toolDefinition.input_schema;
  if (!isRecord(schema) || !isRecord(schema.properties)) return null;

  return { properties: schema.properties };
};

const getAliasKeys = (inputKey: string) => {
  const aliases = new Set([inputKey]);

  if (inputKey.endsWith("ies")) {
    aliases.add(`${inputKey.slice(0, -3)}y`);
  }

  if (inputKey.endsWith("es")) {
    aliases.add(inputKey.slice(0, -2));
  }

  if (inputKey.endsWith("s")) {
    aliases.add(inputKey.slice(0, -1));
  } else {
    aliases.add(`${inputKey}s`);
  }

  return [...aliases].filter(Boolean);
};

const coerceValueForSchema = (value: JsonValue, propertySchema: unknown): JsonValue => {
  if (!isRecord(propertySchema)) return value;
  const schema = getNonNullableMcpSchema(propertySchema as McpJsonSchema);
  const types = Array.isArray(schema?.type) ? schema.type : [schema?.type];
  if (types.length === 1 && types[0] === "integer" && typeof value === "number" && Number.isFinite(value)) {
    return Math.trunc(value);
  }
  if (types.length === 1 && types[0] === "array") {
    const values = Array.isArray(value) ? value : [value];
    return values.map(item => coerceValueForSchema(item, schema?.items));
  }
  return value;
};

const getMappedValue = (
  inputKey: string,
  rawInputs: Record<string, JsonValue>,
  propertySchema: unknown
): JsonValue | undefined => {
  for (const aliasKey of getAliasKeys(inputKey)) {
    const mappedValue = rawInputs[aliasKey];
    if (mappedValue !== undefined) {
      return coerceValueForSchema(mappedValue, propertySchema);
    }
  }

  return undefined;
};

export const normalizeMcpArguments = (
  rawInputs: Record<string, JsonValue>,
  schema: McpToolSchema | null
) => {
  if (!schema) return rawInputs;

  const normalizedInputs: Record<string, JsonValue> = {};

  for (const [inputKey, propertySchema] of Object.entries(schema.properties)) {
    const mappedValue = getMappedValue(inputKey, rawInputs, propertySchema);
    if (mappedValue !== undefined) {
      normalizedInputs[inputKey] = mappedValue;
    }
  }

  return normalizedInputs;
};

/**
 * Creates an MCP (Model Context Protocol) Node for the Skill graph.
 * This node acts as a bridge to execute tools on remote external servers.
 *
 * @param node - The manifest definition for this MCP node.
 * @param context - Shared execution context (reporter, manifest, edges, etc.).
 * @returns An asynchronous Skill graph node function.
 */
export function createMcpNode(node: ManifestNode, context: NodeContext) {
  const {
    manifest,
    reporter,
    edges,
    getLabel,
    runtimeMcpServers,
    runtimeMcpHeaders,
  } = context;

  const serverId = node.data.serverId as string;
  const toolName = node.data.toolName as string;
  const serverConfig = manifest.resolved_mcp_servers[serverId];
  const runtimeServerConfig = runtimeMcpServers[serverId];
  const captured = context.frozenManifest?.mcp_actions[node.id];
  const capturedDefinition = context.frozenManifest?.connection_definitions[serverId];
  const checkSchema = (value: unknown, schema: McpJsonSchema) => {
    try {
      if (fromJSONSchema(schema as Parameters<typeof fromJSONSchema>[0]).safeParse(value).success) return;
    } catch {
      throw new ReleaseError("RELEASE_NOT_READY", 422, "This release's captured MCP schema is unsupported.");
    }
    throw new ReleaseError("MCP_CONTRACT_MISMATCH", 502, "The MCP action no longer satisfies its captured schema.");
  };

  return async (state: GraphState): Promise<GraphState> => {
    if (state.__error__) return {};
    if (!serverConfig || !toolName) {
      logMcpNode("warn", {
        nodeId: node.id,
        serverId,
        toolName,
        status: "missing_config",
      });
      return {};
    }

    const nodeLabel = getLabel(node.id);
    const executionLineage = context.executionLineage;
    const scope = executionLineage
      ? await spawnExecutionScope(executionLineage, {
          scopeType: "tool_run",
          entityType: "mcp_tool",
          entityId: `${serverId}:${toolName}`,
          displayName: nodeLabel,
          metadataJson: {
            nodeId: node.id,
            serverId,
            toolName,
          },
        })
      : null;
    let completionStatus: "completed" | "failed" = "completed";

    try {
      reporter?.onNodeStart?.(nodeLabel);

      const stateUpdates: GraphState = {};
      // Type this strictly as the JSON arguments payload expected by the client
      const localInputs: Record<string, JsonValue> = {};

      const inMap = (node.data.input_mapping || {}) as NodeInputMapping;

      // 1. Input Mapping
      for (const [inputKey, mapping] of Object.entries(inMap)) {
        const resolvedInput = resolveNodeInputMapping(mapping, state);
        if (resolvedInput.found) {
          localInputs[inputKey] = resolvedInput.value as JsonValue;
        }
      }

      // 2. Execution (No try/catch needed!)
      // Note: Record<string, JsonValue> implicitly satisfies the GraphState type
      // expected by the reporter, so no casting is needed here.
      const client = new McpClient(
        {
          id: serverId,
          project_id: runtimeServerConfig?.project_id || "",
          ...serverConfig,
          auth_token: runtimeServerConfig?.auth_token,
          custom_header_keys: runtimeServerConfig?.custom_header_keys || [],
          status: runtimeServerConfig?.status || "Active",
          ...(capturedDefinition ? { ...capturedDefinition, health_url: capturedDefinition.health_url ?? undefined } : {}),
        } as MCPServerConfig,
        context.connectionHeaders?.[serverId] ?? runtimeMcpHeaders,
        executionLineage || undefined,
        () => resolveMcpCredentials(serverId, runtimeServerConfig?.project_id || "")
      );
      const toolSchema = captured ? { properties: captured.input_schema.properties ?? {} } : await getToolSchema(client, toolName);
      const toolArguments = normalizeMcpArguments(localInputs, toolSchema);
      if (captured) checkSchema(toolArguments, captured.input_schema);
      reporter?.onToolStart?.(toolName, toolArguments);

      const result = await client.callTool(toolName, toolArguments);

      // 3. Output Mapping & Error Handling
      if (!result.success) {
        completionStatus = "failed";
        // TypeScript knows `result.error` is guaranteed to be a string here
        stateUpdates["__error__"] =
          `MCP Tool '${toolName}' execution failed: ${result.error}`;
        reporter?.onToolEnd?.(toolName, { error: result.error });
      } else {
        if (captured?.output_schema) checkSchema(result.data, captured.output_schema);
        // TypeScript knows `result.data` is safely available here
        reporter?.onToolEnd?.(toolName, toJsonValue(result.data));

        const outputTarget = (
          node.data.output_mapping as Record<string, string>
        )?.[`mcp_response`];

        if (outputTarget) {
          stateUpdates[outputTarget] = result.data;
        }
      }

      // 4. Finalize node execution
      reporter?.onNodeEnd?.(nodeLabel, stateUpdates, undefined, {
        ...state,
        ...stateUpdates,
      });

      // Look ahead to report unconditional edge traversal
      const outgoingEdges = edges.filter((e) => e.source === node.id);
      if (outgoingEdges.length === 1 && !outgoingEdges[0].data?.label?.trim()) {
        reporter?.onEdgeTraversal?.(
          nodeLabel,
          getLabel(outgoingEdges[0].target)
        );
      }

      return stateUpdates;
    } catch (error) {
      completionStatus = "failed";
      throw error;
    } finally {
      if (scope) {
        await completeExecutionScope(scope.scopeId, completionStatus);
      }
    }
  };
}

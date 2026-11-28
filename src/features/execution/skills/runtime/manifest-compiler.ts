import { SKILL_ENGINE_PROMPTS } from "./prompts";
import { getNodeResourceReference } from "@/src/features/resources/references";
import type { SkillConfig } from "@/src/features/authoring";
import {
  compatibleDataTypes,
  getNodeToolDefinition,
  validateBranchNodes,
  validateExecutionConnections,
  createDefaultModelConfig,
  branchDecisionStateKey,
  compilePinBindings,
  getInterruptMemoryKey,
  getNodeDataPinDefinitions,
  getUnconnectedRequiredInputs,
  hasPersistedDataPin,
  omitUnselectedScalarNodeInputs,
  parseDataPin,
  resolveDataPinDefinition,
  type CanvasDataConnection,
} from "@/src/features/authoring";
import type { MCPServerConfig } from "@/src/features/capabilities";
import { logRuntimeDebug } from "@/src/infrastructure/logging/runtime";
import type { ExecutionLineage } from "@/src/infrastructure/persistence/execution-lineage";
import type { McpRuntimeHeaders } from "@/src/infrastructure/mcp/runtime-headers";
import { executeAgentManifest } from "./skill-executor";
import {
  CompiledManifest,
  FileExportHandler,
  ManifestEdge,
  ManifestExecutionReporter,
  ManifestNode,
  ResolvedServerConfig,
  GraphState,
} from "./types";
import { assertManifestPreservesImmutableInput } from "./immutable-input";
import { GraphValidationError } from "./graph-validation";
import {
  DataConnectionValidationError,
  describeDataConnectionAvailabilityIssue,
  getDataConnectionAvailabilityIssues,
  getExecutionTopology,
} from "./execution-topology";

function ensurePinOutputDefinitions(
  nodes: ManifestNode[]
): ManifestNode[] {
  return nodes.map(node => {
    if (node.type === "response") return node;

    const existing: Record<string, string> = {
      ...(node.data.output_mapping || {}),
    };
    let keys: string[] = [];
    if (node.type === "tool") {
      keys = Object.keys(
        getNodeToolDefinition(node)?.output_schema || {}
      );
    } else if (node.type === "mcp_node") {
      keys = ["mcp_response"];
    } else if (node.type === "interrupt") {
      keys = ["human_input"];
    } else if (node.type === "split_object") {
      keys = Object.keys(node.data.properties || {});
    } else if (node.type === "pack_object") {
      keys = ["object"];
    } else if (node.type === "file_export") {
      keys = ["file"];
    } else if (node.type === "constant_value") {
      keys = ["value"];
    } else if (node.type === "build_array") {
      if (!node.data.items?.length) {
        return { ...node, data: { ...node.data, output_mapping: {} } };
      }
      keys = ["value"];
    } else {
      return node;
    }

    for (const key of keys) existing[key] ||= key;
    return { ...node, data: { ...node.data, output_mapping: existing } } as ManifestNode;
  });
}

function resolvePinOutputType(
  node: ManifestNode,
  key: string
): string | undefined {
  const field = node.type === "trigger"
    ? "initialization_mapping"
    : "output_mapping";
  const resolved = resolveDataPinDefinition(
    node,
    { field, key },
    {}
  );
  if (node.type === "mcp_node" || node.type === "pack_object" || node.type === "file_export") return "object";
  return resolved?.descriptor?.label;
}

function validatePersistedDataConnections(
  nodes: ManifestNode[],
  edges: ManifestEdge[],
  dataConnections: CanvasDataConnection[],
  activeNodeIds: Set<string>
) {
  // Inspect raw wires: filtering invalid pins here would hide stale bindings
  // on active consumers. Disconnected drafts remain outside validation.
  const connections = dataConnections.filter(connection => activeNodeIds.has(connection.target));
  const availabilityIssues = getDataConnectionAvailabilityIssues(
    nodes,
    edges,
    connections
  );
  const availabilityIssueByConnection = new Map(
    availabilityIssues.map(issue => [issue.connectionId, issue])
  );
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const connectedInputs = new Set<string>();

  for (const connection of connections) {
    const source = nodeById.get(connection.source);
    const target = nodeById.get(connection.target);
    if (!source || !target) {
      throw new DataConnectionValidationError(
        `Data connection from ${connection.source} to ${connection.target} references a node that no longer exists.`
      );
    }
    const sourcePin = parseDataPin(connection.sourceHandle);
    const targetPin = parseDataPin(connection.targetHandle);
    if (!sourcePin || !targetPin || source === target) {
      throw new DataConnectionValidationError(
        `Data connection from ${source.data.label} to ${target.data.label} has invalid endpoints.`
      );
    }
    const sourceDefinition = resolveDataPinDefinition(
      source,
      sourcePin,
      {}
    );
    const targetDefinition = resolveDataPinDefinition(
      target,
      targetPin,
      {}
    );
    if (
      !hasPersistedDataPin(source, sourcePin, "output") ||
      !hasPersistedDataPin(target, targetPin, "input") ||
      sourceDefinition === null ||
      targetDefinition === null
    ) {
      throw new DataConnectionValidationError(
        `Data connection from ${source.data.label}.${sourcePin.key} to ${target.data.label}.${targetPin.key} references a pin that no longer exists.`
      );
    }
    const inputId = JSON.stringify([target.id, targetPin.field, targetPin.key]);
    if (connectedInputs.has(inputId)) {
      throw new DataConnectionValidationError(
        `Data input ${target.data.label}.${targetPin.key} has multiple connections. Connect each input to only one output.`
      );
    }
    connectedInputs.add(inputId);
    const availabilityIssue = availabilityIssueByConnection.get(connection.id);
    if (availabilityIssue) {
      throw new DataConnectionValidationError(
        `Data connection from ${source.data.label}.${sourcePin.key} cannot provide a value to ${target.data.label}.${targetPin.key}. ${describeDataConnectionAvailabilityIssue(availabilityIssue, nodes)}`
      );
    }

    // MCP schemas are dynamic and unavailable in this synchronous compiler;
    // their structurally valid definitions intentionally have no descriptor.
    const sourceType = sourceDefinition?.descriptor;
    const targetType = targetDefinition?.descriptor;
    if (
      sourceType &&
      targetType &&
      !compatibleDataTypes(sourceType, targetType)
    ) {
      throw new DataConnectionValidationError(
        `Data connection from ${source.data.label}.${sourcePin.key} (${sourceType.label}) is incompatible with ${target.data.label}.${targetPin.key} (${targetType.label}).`
      );
    }
  }
}

export interface CompiledAgentResult extends GraphState {
  __interrupted__?: boolean;
  __active_node__?: string;
  __active_node_label__?: string;
  __feedback_request__?: string;
  __error__?: unknown;
  extracted_data?: unknown;
}

/**
 * Helper function to resolve and format only the tools and servers
 * actually used within the graph topology.
 */
function resolveDependencies(
  nodes: ManifestNode[],
  allServers: MCPServerConfig[],
  skillModel = createDefaultModelConfig()
) {
  const resolvedTools: CompiledManifest["resolved_skills"] = {};
  const usedServerIds = new Set<string>();

  // Determine which specific tools are used by the graph nodes
  nodes.forEach((n) => {
    const reference = getNodeResourceReference(n);
    if (reference?.kind === "mcp-server" && reference.id) usedServerIds.add(reference.id);
    if (n.type === "tool") {
      const tool = getNodeToolDefinition(n);
      if (!tool) throw new GraphValidationError(`Node "${n.data.label || n.id}" is missing its Tool definition.`);
      resolvedTools[n.id] = {
        // Node-owned Tools are named by their node label; the editor no longer exposes a name.
        name: n.data.label?.trim() || tool.name,
        prompt_template: tool.prompt_template,
        input_schema: tool.input_schema,
        output_schema: tool.output_schema,
        model: createDefaultModelConfig(n.data.model ?? skillModel),
      };
    }
    if (n.type === "mcp_node" && !allServers.some(server => server.id === n.data.serverId)) {
      throw new GraphValidationError(`Node "${n.data.label || n.id}" references missing MCP Server ${n.data.serverId || "(no ID)"}. Restore the MCP Server or update the Skill graph.`);
    }
  });

  const resolvedServers = allServers
    .filter((server) => usedServerIds.has(server.id))
    .reduce(
      (acc, server) => {
        acc[server.id] = {
          name: server.name,
          url: server.url,
          auth_type: server.auth_type,
        };
        return acc;
      },
      {} as Record<string, ResolvedServerConfig>
    );

  return { resolvedTools, resolvedServers };
}

/**
 * Compiles a SkillConfig and its dependencies into a static Manifest,
 * then executes it using the unified skill executor.
 * * @param config - The core skill configuration (nodes, edges, model settings).
 * @param tools - Available LLM tools to resolve dependencies against.
 * @param servers - Available MCP servers to resolve dependencies against.
 * @param input - The structured trigger input.
 * @param reporter - Optional callback handler for execution events.
 * @param threadId - Unique thread identifier for state persistence.
 * @param resumeValue - Value injected when resuming from an interrupted state.
 */
export async function compileAndRunAgent(
  config: SkillConfig,
  servers: MCPServerConfig[],
  input: Record<string, unknown>,
  reporter?: ManifestExecutionReporter,
  threadId: string = "default-thread",
  resumeValue?: unknown,
  runtimeMcpHeaders: McpRuntimeHeaders = {},
  fileExportHandler?: FileExportHandler,
  executionLineage?: ExecutionLineage
): Promise<CompiledAgentResult> {
  logRuntimeDebug(`[manifest-compiler] thread=${threadId} start`);

  // 1. Generate the unified manifest (Compiler Phase)
  const manifest: CompiledManifest = generateManifest(config, servers);

  // 2. Delegate execution to the unified Manifest Executor
  const result = await executeAgentManifest(
    manifest,
    input,
    threadId,
    resumeValue,
    reporter,
    servers,
    runtimeMcpHeaders,
    fileExportHandler,
    executionLineage
  );

  // 3. Map the unified response back to the specific shapes expected by the API/Playground
  if (result.status === "interrupted") {
    logRuntimeDebug(
      `[manifest-compiler] thread=${threadId} interrupted node=${result.node}`
    );
    return {
      ...result.state,
      __interrupted__: true,
      __active_node__: result.node,
      __active_node_label__: result.nodeLabel,
      __feedback_request__: result.feedbackRequest,
    };
  }

  // Safely cast to check for the error property using unknown
  const finalResult = result.result as Record<string, unknown>;

  if (
    finalResult &&
    typeof finalResult === "object" &&
    "error" in finalResult
  ) {
    logRuntimeDebug(`[manifest-compiler] thread=${threadId} completed=error`);
    return {
      extracted_data: { error: finalResult.error },
      __error__: finalResult.error,
    };
  }

  logRuntimeDebug(`[manifest-compiler] thread=${threadId} completed=ok`);
  return {
    extracted_data: finalResult || {},
  };
}

/**
 * Converts a dynamic SkillConfig and global dependencies into a standalone,
 * static CompiledManifest that provides all the execution context needed by the runtime.
 */
export function generateManifest(
  config: SkillConfig,
  allServers: MCPServerConfig[]
): CompiledManifest {
  const orchestration = config.orchestration;
  const model = createDefaultModelConfig(config.model);
  let candidateNodes: ManifestNode[] = (orchestration?.nodes || []).map(
    (node) =>
      node.type === "tool" || node.type === "mcp_node" || node.type === "branch"
        ? {
            ...node,
            data: {
              ...node.data,
              input_mapping: omitUnselectedScalarNodeInputs(
                node.data.input_mapping
              ),
            },
          }
        : node
  );
  const stateSchema = { ...(config.state_schema || {}) };
  const internalStateSchema: Record<string, string> = {};
  const branchIssues = validateBranchNodes(
    candidateNodes,
    orchestration?.edges || []
  );
  if (branchIssues.length > 0) {
    throw new GraphValidationError(`Invalid Path Selector configuration: ${branchIssues.join("; ")}.`);
  }
  const executionTopology = getExecutionTopology(
    candidateNodes,
    orchestration?.edges || []
  );
  const executionConnectionIssues = validateExecutionConnections(
    executionTopology.nodes,
    executionTopology.edges
  );
  if (executionConnectionIssues.length > 0) {
    throw new GraphValidationError(`Invalid execution connections: ${executionConnectionIssues.join("; ")}.`);
  }

  // Validate graph references before schema/pin validation for actionable errors.
  resolveDependencies(executionTopology.nodes, allServers, model);

  candidateNodes = ensurePinOutputDefinitions(candidateNodes);
  const compiled = compilePinBindings(
    candidateNodes,
    orchestration?.editor?.dataConnections ?? [],
    (node, _field, key) => resolvePinOutputType(node, key),
  );
  const activeNodeIds = new Set(getExecutionTopology(
    compiled.nodes,
    orchestration?.edges ?? []
  ).nodes.map(node => node.id));
  validatePersistedDataConnections(
    candidateNodes,
    orchestration?.edges ?? [],
    orchestration?.editor?.dataConnections ?? [],
    activeNodeIds
  );
  candidateNodes = compiled.nodes;
  Object.assign(internalStateSchema, compiled.internalStateSchema);
  const topology = getExecutionTopology(
    candidateNodes,
    orchestration?.edges || []
  );
  const nodes = topology.nodes;
  const edges: ManifestEdge[] = topology.edges;
  const triggerNode = nodes.find(
    (node): node is Extract<ManifestNode, { type: "trigger" }> =>
      node.type === "trigger"
  );

  if (!triggerNode) {
    throw new Error("Manifest is missing a trigger node.");
  }

  assertManifestPreservesImmutableInput(nodes, triggerNode);

  // Share the editor's rules using local schemas; dynamic MCP schemas are
  // checked by the editor/runtime when available, not fetched during compilation.
  const pins = new Map(candidateNodes.map(node => [
    node.id,
    getNodeDataPinDefinitions(node),
  ]));
  const missingInputs = getUnconnectedRequiredInputs({
    nodes: candidateNodes,
    edges: orchestration?.edges || [],
    editor: orchestration?.editor,
  }, nodeId => pins.get(nodeId) ?? []);
  if (missingInputs.length > 0) {
    throw new GraphValidationError(
      `Connect required inputs before saving the skill: ${missingInputs
        .map(issue => `${issue.nodeLabel} (${issue.inputKey})`)
        .join(", ")}.`
    );
  }

  nodes.forEach((node) => {
    if (node.type === "interrupt") {
      internalStateSchema[getInterruptMemoryKey(node.data.label, node.id)] = "string";
    } else if (node.type === "branch") {
      internalStateSchema[branchDecisionStateKey(node.id)] = "array<string>";
    }
  });

  // Resolve only the subset of tools and servers required by this graph
  const { resolvedTools, resolvedServers } = resolveDependencies(
    nodes,
    allServers,
    model
  );

  return {
    metadata: {
      skill_id: config.id,
      description: config.description,
    },
    engine: {
      model: {
        model_name: model.model_name,
        reasoning_effort: model.reasoning_effort,
        temperature: model.temperature,
        provider: model.provider,
        max_tokens: model.max_tokens,
      },
      system_prompt: config.system_prompt,
      state_schema: stateSchema,
      internal_state_schema: internalStateSchema,
    },
    engine_prompts: SKILL_ENGINE_PROMPTS,
    resolved_skills: resolvedTools,
    resolved_mcp_servers: resolvedServers,
    graph_topology: {
      nodes,
      edges,
    },
  };
}

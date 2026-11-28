import { renderEnginePrompt, SKILL_ENGINE_PROMPTS } from "./prompts";
import type { SkillReleaseManifest } from "@/src/features/authoring";
import { resolveFrozenAdapter } from "@/src/features/execution/shared/frozen-model";
import type { ExecutionLineage } from "@/src/infrastructure/persistence/execution-lineage";
import {
  deleteSkillRunCheckpoint,
  loadSkillRunCheckpoint,
  saveSkillRunCheckpoint,
} from "@/src/infrastructure/persistence/skill-run-checkpoints";
import { logRuntimeDebug } from "@/src/infrastructure/logging/runtime";
import {
  getInterruptMemoryKey,
  createDefaultModelConfig,
} from "@/src/features/authoring";

import {
  GraphState,
  CompiledManifest,
  FileExportHandler,
  ManifestExecutionReporter,
  NodeContext,
} from "./types";
import type {
  ResponseManifestNode,
  TriggerManifestNode,
} from "@/src/features/authoring";
import type { MCPServerConfig } from "@/src/features/capabilities";
import type { McpRuntimeHeaders } from "@/src/infrastructure/mcp/runtime-headers";
import { buildInterruptPrompt } from "./nodes/interrupt-node";
import { getExecutionTopology } from "./execution-topology";
import {
  assertManifestPreservesImmutableInput,
  createImmutableInputState,
  omitImmutableInputEnvelope,
} from "./immutable-input";
import { END, START } from "./graph-constants";
import {
  applyUpdates,
  buildStateChannels,
  createSkillGraph,
  initialRunState,
  runSkillGraph,
} from "./graph-runner";
import { projectReportedRunState } from "./internal-state";
import {
  describeSkillInputIssues,
  validateSkillInput,
  type SkillInputIssue,
} from "./trigger-input";

function visibleReporterState(state: GraphState, manifest: CompiledManifest) {
  return projectReportedRunState(
    omitImmutableInputEnvelope(state) || {},
    manifest.graph_topology.nodes,
    Object.keys(manifest.engine.internal_state_schema || {})
  );
}

function createSafeReporter(
  manifest: CompiledManifest,
  reporter?: ManifestExecutionReporter
): ManifestExecutionReporter | undefined {
  if (!reporter) return undefined;

  return {
    ...reporter,
    onNodeEnd: (node, stateUpdates, reasoning, fullState, modelName) =>
      reporter.onNodeEnd?.(
        node,
        visibleReporterState(stateUpdates, manifest),
        reasoning,
        fullState ? visibleReporterState(fullState, manifest) : undefined,
        modelName
      ),
  };
}

/**
 * Validates the trigger input against the trigger node's expected payload.
 * Validation is deterministic: no model extracts or repairs fields.
 */
function validateTriggerInput(
  input: unknown,
  triggerNode: TriggerManifestNode,
  context: NodeContext
): { parsedInput?: GraphState; errorPayload?: { error: string; issues: SkillInputIssue[] } } {
  const { reporter, getLabel } = context;
  reporter?.onNodeStart?.(getLabel(triggerNode.id));

  const validation = validateSkillInput(
    triggerNode.data.expected_payload,
    input
  );
  if (validation.ok) return { parsedInput: validation.value };

  const errorPayload = {
    error: describeSkillInputIssues(validation.issues),
    issues: validation.issues,
  };
  reporter?.onNodeEnd?.(
    getLabel(triggerNode.id),
    errorPayload,
    "Validation failed",
    errorPayload
  );
  return { errorPayload };
}

/**
 * Main execution lifecycle for an Agent Skill Workflow.
 * Coordinates input validation, graph assembly, execution, and persistence of
 * paused runs. A new run on a thread never continues an earlier run's state.
 */
export async function executeAgentManifest(
  manifest: CompiledManifest,
  input: unknown,
  threadId: string,
  resumeData?: unknown,
  reporter?: ManifestExecutionReporter,
  availableMcpServers: MCPServerConfig[] = [],
  runtimeMcpHeaders: McpRuntimeHeaders = {},
  fileExportHandler?: FileExportHandler,
  executionLineage?: ExecutionLineage,
  frozen?: { manifest: SkillReleaseManifest; connectionHeaders: Record<string, McpRuntimeHeaders> }
) {
  const safeReporter = createSafeReporter(manifest, reporter);

  // A released, empty trigger has no model work or checkpoint to resume.
  // Keep this valid authoring case executable without provider credentials.
  const soleNode = manifest.graph_topology.nodes[0];
  if (frozen && resumeData === undefined && manifest.graph_topology.nodes.length === 1
    && soleNode?.type === "trigger" && Object.keys(soleNode.data.expected_payload ?? {}).length === 0) {
    safeReporter?.onNodeStart?.(soleNode.data.label);
    safeReporter?.onNodeEnd?.(soleNode.data.label, {}, "Empty trigger completed.", {});
    return { status: "completed", result: {} };
  }

  // --- 1. SETUP & CONTEXT ---
  // Tool nodes call their model through the direct adapter; this is the Skill's default model.
  const modelName = frozen
    ? resolveFrozenAdapter(frozen.manifest.effective_models.skill).modelName
    : createDefaultModelConfig(manifest.engine.model).model_name;

  logRuntimeDebug(`[skill-executor] model=${modelName}`);

  const globalPersona = manifest.engine.system_prompt
    ? renderEnginePrompt(manifest.engine_prompts.global_persona || SKILL_ENGINE_PROMPTS.global_persona, { __system_prompt__: manifest.engine.system_prompt })
    : "";

  // Limit execution to the active graph and its utility dependencies.
  const { nodes, edges } = getExecutionTopology(
    manifest.graph_topology.nodes,
    manifest.graph_topology.edges
  );
  manifest = { ...manifest, graph_topology: { nodes, edges } };

  const triggerNode = nodes.find(
    (n): n is TriggerManifestNode => n.type === "trigger"
  );
  const responseNodes = nodes.filter(
    (n): n is ResponseManifestNode => n.type === "response"
  );

  if (!triggerNode) throw new Error("Manifest is missing a trigger node.");
  assertManifestPreservesImmutableInput(nodes, triggerNode);

  const getLabel = (id: string) => {
    if (id === START) return "START";
    if (id === END) return "END";
    const label = nodes.find((n) => n.id === id)?.data.label;
    return typeof label === "string" && label.trim() ? label : id;
  };

  const runtimeMcpServers = availableMcpServers.reduce(
    (acc, server) => {
      acc[server.id] = server;
      return acc;
    },
    {} as Record<string, MCPServerConfig>
  );

  const context: NodeContext = {
    frozenManifest: frozen?.manifest,
    connectionHeaders: frozen?.connectionHeaders,
    manifest,
    runtimeMcpServers,
    runtimeMcpHeaders,
    fileExportHandler,
    reporter: safeReporter,
    edges,
    getLabel,
    globalPersona,
    executionLineage,
  };
  let initialState: GraphState = {};

  // --- 2. INPUT EXTRACTION & VALIDATION ---
  if (resumeData === undefined) {
    const { parsedInput, errorPayload } = validateTriggerInput(
      input,
      triggerNode,
      context
    );
    if (errorPayload) return { status: "completed", result: errorPayload };

    // --- 3. STATE INITIALIZATION ---
    initialState = createImmutableInputState(
      JSON.stringify(input),
      parsedInput || {},
      triggerNode
    );

    safeReporter?.onNodeEnd?.(
      getLabel(triggerNode.id),
      initialState,
      "Validated input and initialized state",
      initialState
    );
  }

  // --- 4. GRAPH ASSEMBLY ---
  const graph = createSkillGraph(nodes, edges, responseNodes, context);
  let channels = buildStateChannels(manifest, Object.keys(initialState));
  let state: GraphState;
  let startAt: string;
  let resumingAt: string | undefined;

  if (resumeData !== undefined) {
    // Resuming from an interrupt: restore the paused state and record the reply.
    const checkpoint = await loadSkillRunCheckpoint(threadId);
    const activeInterruptNode = checkpoint && nodes.find(
      (node) => node.id === checkpoint.nextNodeId && node.type === "interrupt"
    );
    if (!checkpoint || !activeInterruptNode) {
      throw new Error("Cannot resume skill: no active interrupt node found.");
    }
    channels = buildStateChannels(manifest, Object.keys(checkpoint.state));
    const resumeStateKey = getInterruptMemoryKey(
      activeInterruptNode.data.label,
      activeInterruptNode.id
    );
    state = applyUpdates(channels, checkpoint.state, { [resumeStateKey]: resumeData });
    startAt = activeInterruptNode.id;
    resumingAt = activeInterruptNode.id;
  } else {
    // Initial start. Only a graph with an Interrupt can pause or be resumed, so
    // Skills without one never touch paused-run storage.
    if (graph.interruptNodeIds.size > 0) await deleteSkillRunCheckpoint(threadId);
    state = initialRunState(channels, initialState);
    const triggerOutEdges = edges.filter(
      (e) => nodes.find((n) => n.id === e.source)?.type === "trigger"
    );
    if (
      triggerOutEdges.length === 1 &&
      !triggerOutEdges[0].data?.label?.trim()
    ) {
      safeReporter?.onEdgeTraversal?.(
        getLabel(triggerNode.id),
        getLabel(triggerOutEdges[0].target)
      );
    }
    startAt = await graph.route(START, state);
  }

  // --- 5. EXECUTION ---
  let outcome: Awaited<ReturnType<typeof runSkillGraph>>;
  try {
    outcome = await runSkillGraph({ graph, channels, state, startAt, resumingAt });
  } catch (error) {
    // A failed run is not resumable; keep no paused state for the thread.
    if (resumingAt) await deleteSkillRunCheckpoint(threadId).catch(() => undefined);
    throw error;
  }
  const finalState = outcome.state;

  // --- 6. RESULT HANDLING ---
  if (outcome.pausedAt) {
    const activeNodeId = outcome.pausedAt;
    await saveSkillRunCheckpoint(threadId, { nextNodeId: activeNodeId, state: finalState });

    return {
      status: "interrupted",
      node: activeNodeId,
      nodeLabel: getLabel(activeNodeId),
      feedbackRequest: buildInterruptPrompt(
        activeNodeId,
        nodes,
        finalState,
        getLabel
      ),
      state: visibleReporterState(finalState, manifest),
    };
  }

  if (resumingAt) await deleteSkillRunCheckpoint(threadId);

  if (finalState.__error__) {
    safeReporter?.onNodeEnd?.(
      "System Error Handler",
      { error: finalState.__error__ },
      `Execution aborted early.`,
      finalState
    );
    return { status: "completed", result: { error: finalState.__error__ } };
  }

  return { status: "completed", result: finalState.__final_payload__ || {} };
}

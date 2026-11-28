import {
  defaultInterruptPrompt,
  getInterruptMemoryKey,
  renderInterruptPrompt,
  type InterruptManifestNode,
  type NodeInputMapping,
} from "@/src/features/authoring";
import { ManifestNode, NodeContext, GraphState } from "../types";
import { resolveNodeInputMapping } from "../input-mapping";
import { resolveObjectSplitInputs } from "../object-split";

/**
 * Creates an Interrupt Node for the Skill graph.
 * This node acts as a pause point for human-in-the-loop (HITL) interactions.
 * The Skill runner pauses BEFORE this node executes and saves the run.
 * When execution resumes, the user's input is restored from checkpoint state
 * and published through the node's output pin channel.
 * @param node - The manifest definition for the interrupt node.
 * @param context - Shared execution context (reporter, edges, getLabel, etc.).
 * @returns An asynchronous Skill graph node function.
 */
export function createInterruptNode(node: ManifestNode, context: NodeContext) {
  const { reporter, edges, getLabel } = context;

  return async (state: GraphState): Promise<GraphState> => {
    // 1. Halt execution immediately if a system error was flagged previously
    if (state.__error__) return {};

    const nodeLabel = getLabel(node.id);
    reporter?.onNodeStart?.(nodeLabel);

    // 2. Extract and safely format the human feedback provided during the resume call
    const targetStateKey = getInterruptMemoryKey(node.data.label, node.id);
    const rawFeedback = state[targetStateKey];
    const feedbackString =
      typeof rawFeedback === "object"
        ? JSON.stringify(rawFeedback)
        : String(rawFeedback || "");

    const stateUpdates: GraphState = {};

    // 3. Preserve the raw feedback type (e.g. if the user submitted JSON)
    stateUpdates[targetStateKey] = rawFeedback !== undefined ? rawFeedback : "";
    const outputTarget = (node.data.output_mapping as Record<string, string>)
      ?.human_input;
    if (outputTarget && outputTarget !== targetStateKey) {
      stateUpdates[outputTarget] =
        rawFeedback !== undefined ? rawFeedback : "";
    }

    // 4. Report the successful processing of the human input
    reporter?.onNodeEnd?.(
      nodeLabel,
      stateUpdates,
      `Human responded with: ${feedbackString}`,
      { ...state, ...stateUpdates }
    );

    // 5. Look ahead to report unconditional edge traversal (for UI visual tracking)
    const outgoingEdges = edges.filter((e) => e.source === node.id);
    if (outgoingEdges.length === 1 && !outgoingEdges[0].data?.label?.trim()) {
      reporter?.onEdgeTraversal?.(nodeLabel, getLabel(outgoingEdges[0].target));
    }

    return stateUpdates;
  };
}

/**
 * Renders the author-written prompt for a paused Interrupt from its connected
 * inputs. Data utilities are projected for this consumer exactly as they would
 * be for node execution. No model is called.
 */
export function buildInterruptPrompt(
  nodeId: string,
  nodes: ManifestNode[],
  state: GraphState,
  getLabel: (id: string) => string
) {
  const node = nodes.find(
    (candidate): candidate is InterruptManifestNode =>
      candidate.id === nodeId && candidate.type === "interrupt"
  );
  if (!node) return defaultInterruptPrompt(getLabel(nodeId));

  const projected = resolveObjectSplitInputs(nodes, node, state);
  const mapping = (node.data.input_mapping ?? {}) as NodeInputMapping;
  const values: Record<string, unknown> = {};
  for (const input of node.data.inputs ?? []) {
    const resolved = resolveNodeInputMapping(mapping[input.id], projected);
    if (resolved.found) values[input.id] = resolved.value;
  }
  return renderInterruptPrompt({ ...node.data, label: getLabel(node.id) }, values);
}

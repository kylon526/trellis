import type {
  BranchManifestNode,
  ResponseManifestNode,
  ToolManifestNode,
} from "@/src/features/authoring";
import { END, START } from "./graph-constants";
import {
  IMMUTABLE_INPUT_STATE_KEY,
  assertImmutableInputEnvelopeIntegrity,
  assertImmutableInputIntegrity,
  assertNoImmutableInputWrites,
  getImmutableInputEnvelope,
} from "./immutable-input";
import { createBranchNode, createBranchRouter } from "./nodes/branch-node";
import { createInterruptNode } from "./nodes/interrupt-node";
import { createMcpNode } from "./nodes/mcp-node";
import { createResponseNode } from "./nodes/response-node";
import { createToolNode } from "./nodes/tool-node";
import { resolveObjectSplitInputs } from "./object-split";
import type {
  CompiledManifest,
  GraphState,
  ManifestEdge,
  ManifestNode,
  NodeContext,
} from "./types";

/**
 * A run executes at most this many nodes per invocation (a start or a resume),
 * the same bound as LangGraph's default recursion limit, so a Path Selector
 * loop cannot run forever.
 */
export const MAX_SKILL_STEPS = 25;

export class SkillStepLimitError extends Error {
  constructor() {
    super(`Skill run reached its limit of ${MAX_SKILL_STEPS} steps without finishing. Check for Path Selector routes that loop.`);
    this.name = "SkillStepLimitError";
  }
}

type Reducer = (previous: unknown, next: unknown) => unknown;
const latestValue: Reducer = (previous, next) => (next === undefined ? previous : next);
// The trigger's input envelope is written once and never replaced.
const firstValue: Reducer = (previous, next) => (previous !== null && previous !== undefined ? previous : next);

/**
 * Declares the run's state keys and how updates combine. Every key starts as
 * null. Updates to undeclared keys are ignored, as they were under LangGraph.
 */
export function buildStateChannels(manifest: CompiledManifest, extraKeys: Iterable<string> = []) {
  const channels = new Map<string, Reducer>([
    [IMMUTABLE_INPUT_STATE_KEY, firstValue],
    ["__final_payload__", latestValue],
    ["__error__", latestValue],
  ]);
  for (const key of Object.keys({ ...manifest.engine.state_schema, ...manifest.engine.internal_state_schema })) {
    if (!channels.has(key)) channels.set(key, latestValue);
  }
  for (const key of extraKeys) {
    if (!channels.has(key)) channels.set(key, latestValue);
  }
  return channels;
}

export function initialRunState(channels: Map<string, Reducer>, input: GraphState) {
  const empty: GraphState = Object.fromEntries([...channels.keys()].map(key => [key, null]));
  return applyUpdates(channels, empty, input);
}

export function applyUpdates(channels: Map<string, Reducer>, state: GraphState, updates: GraphState): GraphState {
  const next = { ...state };
  for (const [key, value] of Object.entries(updates)) {
    const reduce = channels.get(key);
    if (reduce) next[key] = reduce(next[key], value);
  }
  return next;
}

type NodeRunner = (state: GraphState) => Promise<GraphState>;

export type SkillGraph = {
  runners: Map<string, NodeRunner>;
  interruptNodeIds: Set<string>;
  /** Chooses the node after `sourceId` (or START) given the updated state; END stops the run. */
  route: (sourceId: string, state: GraphState) => Promise<string>;
};

/**
 * Builds node runners and routing from the active topology. Each runner checks
 * immutable-input integrity around the node and projects data utilities for
 * that consumer. Routing sends a run to END as soon as `__error__` is set.
 */
export function createSkillGraph(
  nodes: ManifestNode[],
  edges: ManifestEdge[],
  responseNodes: ResponseManifestNode[],
  context: NodeContext
): SkillGraph {
  const protect = (nodeId: string, runNode: NodeRunner): NodeRunner => async (state) => {
    const nodeLabel = context.getLabel(nodeId);
    const immutableEnvelope = getImmutableInputEnvelope(state);
    assertImmutableInputIntegrity(state, nodeLabel);
    const consumer = nodes.find(node => node.id === nodeId)!;
    const projectedState = resolveObjectSplitInputs(nodes, consumer, state);
    const updates = await runNode(projectedState);
    assertImmutableInputIntegrity(projectedState, nodeLabel);
    assertImmutableInputEnvelopeIntegrity(projectedState, immutableEnvelope, nodeLabel);
    assertImmutableInputIntegrity(state, nodeLabel);
    assertNoImmutableInputWrites(state, updates, nodeLabel);
    return updates;
  };

  const runners = new Map<string, NodeRunner>();
  for (const node of nodes) {
    if (node.type === "tool") runners.set(node.id, protect(node.id, createToolNode(node as ToolManifestNode, context)));
    else if (node.type === "mcp_node") runners.set(node.id, protect(node.id, createMcpNode(node, context)));
    else if (node.type === "interrupt") runners.set(node.id, protect(node.id, createInterruptNode(node, context)));
    else if (node.type === "branch") runners.set(node.id, protect(node.id, createBranchNode(node as BranchManifestNode, context)));
  }
  for (const node of responseNodes) runners.set(node.id, protect(node.id, createResponseNode(node, context)));

  // Trigger edges leave the virtual START node.
  const edgesBySource = new Map<string, ManifestEdge[]>();
  for (const edge of edges) {
    const source = nodes.find(node => node.id === edge.source)?.type === "trigger" ? START : edge.source;
    edgesBySource.set(source, [...(edgesBySource.get(source) ?? []), edge]);
  }

  const routers = new Map<string, (state: GraphState) => Promise<string> | string>();
  for (const [sourceId, outgoing] of edgesBySource) {
    const branchNode = nodes.find((node): node is BranchManifestNode => node.id === sourceId && node.type === "branch");
    if (branchNode) {
      routers.set(sourceId, createBranchRouter(branchNode, outgoing, context));
    } else {
      // Execution pins accept one edge; only the first outgoing edge is followed.
      const target = outgoing[0].target;
      routers.set(sourceId, state => (state.__error__ ? END : target));
    }
  }

  return {
    runners,
    interruptNodeIds: new Set(nodes.filter(node => node.type === "interrupt").map(node => node.id)),
    // An unwired trigger, or a node with no outgoing edge, ends the run.
    route: async (sourceId, state) => (await routers.get(sourceId)?.(state)) ?? END,
  };
}

/**
 * Runs nodes one at a time from `startAt` until END, applying each node's
 * updates before routing. The run pauses before any Interrupt node, except the
 * one being resumed (`resumingAt`), and reports where it paused.
 */
export async function runSkillGraph(options: {
  graph: SkillGraph;
  channels: Map<string, Reducer>;
  state: GraphState;
  startAt: string;
  resumingAt?: string;
}): Promise<{ state: GraphState; pausedAt?: string }> {
  const { graph, channels } = options;
  let state = options.state;
  let current = options.startAt;
  let resuming = options.resumingAt;
  let steps = 0;

  while (current !== END) {
    if (graph.interruptNodeIds.has(current) && current !== resuming) return { state, pausedAt: current };
    resuming = undefined;
    const runner = graph.runners.get(current);
    if (!runner) throw new Error(`Skill graph has no executable node "${current}".`);
    if (++steps > MAX_SKILL_STEPS) throw new SkillStepLimitError();
    state = applyUpdates(channels, state, await runner(state));
    current = await graph.route(current, state);
  }
  return { state };
}

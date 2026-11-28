import { test, expect } from "@playwright/test";
import {
  DEFAULT_SKILL_CONFIG,
  getInterruptMemoryKey,
  type ManifestNode,
  type SkillConfig,
  type TriggerManifestNode,
} from "@/src/features/authoring";
import { dataPinId } from "@/src/features/authoring/canvas/data-connections";
import { generateManifest } from "@/src/features/execution/skills";
import { END, START } from "@/src/features/execution/skills/runtime/graph-constants";
import {
  applyUpdates,
  buildStateChannels,
  createSkillGraph,
  initialRunState,
  MAX_SKILL_STEPS,
  runSkillGraph,
  SkillStepLimitError,
  type SkillGraph,
} from "@/src/features/execution/skills/runtime/graph-runner";
import { createImmutableInputState, IMMUTABLE_INPUT_STATE_KEY } from "@/src/features/execution/skills/runtime/immutable-input";
import type { CompiledManifest, GraphState, NodeContext } from "@/src/features/execution/skills/runtime/types";

const trigger: ManifestNode = { id: "trigger", type: "trigger", position: { x: 0, y: 0 },
  data: { label: "Trigger", expected_payload: { request: "string" }, initialization_mapping: { request: "request" } } };

function compile(nodes: ManifestNode[], edges: Array<[string, string]>, wires: Array<[string, string, string, string]>) {
  const config: SkillConfig = { ...DEFAULT_SKILL_CONFIG, id: "skill", name: "Runner skill", orchestration: {
    nodes: [trigger, ...nodes],
    edges: edges.map(([source, target]) => ({ id: `${source}-${target}`, source, target })),
    viewport: { x: 0, y: 0, zoom: 1 },
    editor: { dataConnections: wires.map(([source, sourceKey, target, targetKey]) => ({
      id: `${source}-${sourceKey}-${target}-${targetKey}`,
      source, sourceHandle: dataPinId(source === "trigger" ? "initialization_mapping" : "output_mapping", sourceKey),
      target, targetHandle: dataPinId("input_mapping", targetKey),
    })) },
  } };
  return generateManifest(config, []);
}

function prepare(manifest: CompiledManifest, input: GraphState) {
  const nodes = manifest.graph_topology.nodes;
  const context: NodeContext = { manifest, runtimeMcpServers: {}, runtimeMcpHeaders: {}, edges: manifest.graph_topology.edges,
    getLabel: id => id, globalPersona: "" };
  const graph = createSkillGraph(nodes, manifest.graph_topology.edges,
    nodes.filter(node => node.type === "response") as Parameters<typeof createSkillGraph>[2], context);
  const initial = createImmutableInputState(JSON.stringify(input), input,
    nodes.find((node): node is TriggerManifestNode => node.type === "trigger")!);
  const channels = buildStateChannels(manifest, Object.keys(initial));
  return { graph, channels, state: initialRunState(channels, initial) };
}

const approvalGraph = () => compile([
  { id: "approval", type: "interrupt", position: { x: 0, y: 0 }, data: { label: "Approval", output_mapping: { human_input: "approval" } } },
  { id: "response", type: "response", position: { x: 0, y: 0 }, data: { label: "Response",
    inputs: [{ id: "request", name: "request", type: "string" }, { id: "answer", name: "answer", type: "string" }] } },
], [["trigger", "approval"], ["approval", "response"]], [
  ["trigger", "request", "response", "request"],
  ["approval", "human_input", "response", "answer"],
]);

test("state channels start as null, keep the first input envelope, and ignore undeclared keys", () => {
  const manifest = approvalGraph();
  const channels = buildStateChannels(manifest, ["extra"]);
  const state = initialRunState(channels, { extra: 1, [IMMUTABLE_INPUT_STATE_KEY]: { version: 1 } });
  expect(state.__error__).toBeNull();
  expect(state.__final_payload__).toBeNull();
  expect(state.extra).toBe(1);
  const next = applyUpdates(channels, state, { undeclared: true, extra: undefined, __error__: "boom",
    [IMMUTABLE_INPUT_STATE_KEY]: { version: 2 } });
  expect(next).not.toHaveProperty("undeclared");
  expect(next.extra).toBe(1);
  expect(next.__error__).toBe("boom");
  expect(next[IMMUTABLE_INPUT_STATE_KEY]).toEqual({ version: 1 });
});

test("a run pauses before an Interrupt and resumes from it with the reply", async () => {
  const manifest = approvalGraph();
  const { graph, channels, state } = prepare(manifest, { request: "Publish" });
  const startAt = await graph.route(START, state);
  expect(startAt).toBe("approval");

  const paused = await runSkillGraph({ graph, channels, state, startAt });
  expect(paused.pausedAt).toBe("approval");
  expect(paused.state.__final_payload__).toBeNull();

  // Resume as the executor does after reloading the saved state.
  const restored = JSON.parse(JSON.stringify(paused.state)) as GraphState;
  const key = getInterruptMemoryKey("Approval", "approval");
  const resumed = await runSkillGraph({ graph, channels, state: applyUpdates(channels, restored, { [key]: "Approved" }),
    startAt: "approval", resumingAt: "approval" });
  expect(resumed.pausedAt).toBeUndefined();
  expect(resumed.state.__final_payload__).toEqual({ request: "Publish", answer: "Approved" });
});

test("a step that records an error ends the run before later steps", async () => {
  const saved = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    const manifest = compile([
      { id: "tool", type: "tool", position: { x: 0, y: 0 }, data: { label: "Summarize",
        input_mapping: { request: "request" }, output_mapping: { summary: "summary" },
        tool: { name: "Summarize", description: "", prompt_template: "Summarize {request}.", input_schema: { request: "string" }, output_schema: { summary: "string" } } } },
      { id: "response", type: "response", position: { x: 0, y: 0 }, data: { label: "Response", inputs: [] } },
    ], [["trigger", "tool"], ["tool", "response"]], [["trigger", "request", "tool", "request"]]);
    const { graph, channels, state } = prepare(manifest, { request: "Publish" });

    const result = await runSkillGraph({ graph, channels, state, startAt: await graph.route(START, state) });
    expect(result.state.__error__).toContain("Tool Summarize failed execution");
    expect(result.state.__error__).toContain("OPENAI_API_KEY");
    expect(result.state.__final_payload__).toBeNull();
  } finally {
    if (saved === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = saved;
  }
});

test("an unwired trigger ends immediately", async () => {
  const { graph, channels, state } = prepare(compile([], [], []), { request: "Publish" });
  expect(await graph.route(START, state)).toBe(END);
  await expect(runSkillGraph({ graph, channels, state, startAt: END })).resolves.toEqual({ state });
});

test("a looping graph stops at the step limit", async () => {
  let runs = 0;
  const loop: SkillGraph = {
    runners: new Map([["a", async () => { runs += 1; return {}; }]]),
    interruptNodeIds: new Set(),
    route: async () => "a",
  };
  await expect(runSkillGraph({ graph: loop, channels: new Map(), state: {}, startAt: "a" })).rejects.toThrow(SkillStepLimitError);
  expect(runs).toBe(MAX_SKILL_STEPS);
});

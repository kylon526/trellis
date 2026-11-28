import { test, expect } from "@playwright/test";
import {
  getInterruptPromptSegments,
  renderInterruptPrompt,
  type InterruptNodeData,
  type ManifestNode,
  type SkillConfig,
} from "@/src/features/authoring";
import { dataPinId } from "@/src/features/authoring/canvas/data-connections";
import { disconnectDataWire } from "@/src/features/authoring/canvas/data-connections";
import { DEFAULT_SKILL_CONFIG } from "@/src/features/authoring";
import { generateManifest } from "@/src/features/execution/skills";
import { buildInterruptPrompt } from "@/src/features/execution/skills/runtime/nodes/interrupt-node";

const interruptData = (data: Partial<InterruptNodeData> = {}): InterruptNodeData => ({
  label: "Approval",
  inputs: [
    { id: "name", name: "customer_name", type: "string" },
    { id: "order", name: "order", type: "object" },
  ],
  prompt: [
    { type: "text", value: "Approve the order for " },
    { type: "input", inputId: "name" },
    { type: "text", value: "? Details: " },
    { type: "input", inputId: "order" },
  ],
  ...data,
});

test("prompts insert strings as written and other values as JSON", () => {
  expect(renderInterruptPrompt(interruptData(), { name: "Avery", order: { total: 42, rush: false } }))
    .toBe('Approve the order for Avery? Details: {"total":42,"rush":false}');
  expect(renderInterruptPrompt(interruptData(), { name: "Avery" }))
    .toBe("Approve the order for Avery? Details: (none)");
});

test("references to removed inputs render as nothing, and an empty prompt uses the default", () => {
  expect(renderInterruptPrompt(interruptData({ inputs: [] }), { name: "Avery" })).toBe("Approve the order for ? Details:");
  expect(renderInterruptPrompt(interruptData({ prompt: [] }), {})).toBe('Provide input for "Approval" to continue.');
  expect(renderInterruptPrompt(interruptData({ prompt: [{ type: "text", value: "   " }] }), {})).toBe('Provide input for "Approval" to continue.');
});

test("a legacy free-text request is shown verbatim until a prompt is written", () => {
  const legacy = { label: "Approval", custom_instructions: "  Ask whether to continue.  " };
  expect(getInterruptPromptSegments(legacy)).toEqual([{ type: "text", value: "Ask whether to continue." }]);
  expect(renderInterruptPrompt(legacy, {})).toBe("Ask whether to continue.");
  expect(renderInterruptPrompt({ ...legacy, prompt: [] }, {})).toBe('Provide input for "Approval" to continue.');
  expect(getInterruptPromptSegments({})).toEqual([]);
});

test("a paused run's prompt is rendered from compiled connections, including data utilities, without a model", () => {
  const nodes: ManifestNode[] = [
    { id: "trigger", type: "trigger", position: { x: 0, y: 0 },
      data: { label: "Trigger", expected_payload: { customer_name: "string" }, initialization_mapping: { customer_name: "customer_name" } } },
    { id: "constant", type: "constant_value", position: { x: 0, y: 200 },
      data: { label: "Deadline", value_type: "string", value: "Friday", output_mapping: { value: "value_constant" } } },
    { id: "approval", type: "interrupt", position: { x: 300, y: 0 }, data: {
      label: "Approval",
      inputs: [{ id: "name", name: "customer_name", type: "string" }, { id: "deadline", name: "deadline", type: "string" }],
      prompt: [{ type: "text", value: "Approve " }, { type: "input", inputId: "name" }, { type: "text", value: " by " }, { type: "input", inputId: "deadline" }, { type: "text", value: "?" }],
      output_mapping: { human_input: "approval_feedback" },
    } },
  ];
  const config: SkillConfig = { ...DEFAULT_SKILL_CONFIG, id: "skill", name: "Approval skill", orchestration: {
    nodes,
    edges: [{ id: "trigger-approval", source: "trigger", target: "approval" }],
    viewport: { x: 0, y: 0, zoom: 1 },
    editor: { dataConnections: [
      { id: "wire-name", source: "trigger", sourceHandle: dataPinId("initialization_mapping", "customer_name"),
        target: "approval", targetHandle: dataPinId("input_mapping", "name") },
      { id: "wire-deadline", source: "constant", sourceHandle: dataPinId("output_mapping", "value"),
        target: "approval", targetHandle: dataPinId("input_mapping", "deadline") },
    ] },
  } };
  const manifest = generateManifest(config, []);
  const compiled = manifest.graph_topology.nodes;
  const trigger = compiled.find(node => node.id === "trigger")!;
  const nameChannel = (trigger.data.initialization_mapping as Record<string, string>).customer_name;

  expect(buildInterruptPrompt("approval", compiled, { [nameChannel]: "Avery" }, id => id))
    .toBe("Approve Avery by Friday?");
  expect(buildInterruptPrompt("missing", compiled, {}, () => "Missing"))
    .toBe('Provide input for "Missing" to continue.');
});

test("disconnecting an Interrupt input removes it and its prompt references", () => {
  const interrupt: ManifestNode = { id: "approval", type: "interrupt", position: { x: 0, y: 0 }, data: interruptData() };
  const trigger: ManifestNode = { id: "trigger", type: "trigger", position: { x: 0, y: 0 },
    data: { label: "Trigger", expected_payload: { customer_name: "string" }, initialization_mapping: { customer_name: "customer_name" } } };
  const graph = {
    nodes: [trigger, interrupt],
    edges: [],
    editor: { dataConnections: [{ id: "wire-name", source: "trigger", sourceHandle: dataPinId("initialization_mapping", "customer_name"),
      target: "approval", targetHandle: dataPinId("input_mapping", "name") }] },
  };

  const next = disconnectDataWire(graph, "wire-name");
  const data = next.nodes.find(node => node.id === "approval")!.data as InterruptNodeData;
  expect(data.inputs).toEqual([{ id: "order", name: "order", type: "object" }]);
  expect(data.prompt).toEqual([
    { type: "text", value: "Approve the order for " },
    { type: "text", value: "? Details: " },
    { type: "input", inputId: "order" },
  ]);
  expect(next.editor?.dataConnections).toEqual([]);
});

import { expect, test } from "@playwright/test";
import {
  DEFAULT_SKILL_CONFIG,
  type ManifestNode,
  type SkillConfig,
} from "@/src/features/authoring";
import { dataPinId } from "@/src/features/authoring/canvas/data-connections";
import { generateManifest } from "@/src/features/execution/skills/runtime/manifest-compiler";
import { DataConnectionValidationError } from "@/src/features/execution/skills/runtime/execution-topology";
import { GraphValidationError } from "@/src/features/execution/skills/runtime/graph-validation";
import { requiredInputGraph } from "../../support/requiredInputGraph";
import { invalidBranchRouteGraph } from "../../support/invalidBranchRouteGraph";
import { dataInputWireGraph } from "../../support/dataInputWireGraph";
import { invalidExecutionHandleGraph } from "../../support/executionHandleGraph";

test("fabricated execution handles cannot bypass connection limits", () => {
  const orchestration = invalidExecutionHandleGraph("source");
  const compile = () => generateManifest({ ...DEFAULT_SKILL_CONFIG, orchestration }, []);
  expect(compile).toThrow(GraphValidationError);
  expect(compile).toThrow(/invalid execution .* handle/);

  // Handle identity is checked even without competing connections.
  orchestration.edges = orchestration.edges.filter(edge => edge.id !== "fallback");
  expect(compile).toThrow(/invalid execution .* handle/);

  orchestration.edges = orchestration.edges.filter(edge => edge.source !== "trigger");
  expect(compile().graph_topology.nodes.map(node => node.id)).toEqual(["trigger"]);
});

test("data inputs reject multiple wires while allowing output fan-out and drafts", () => {
  const orchestration = dataInputWireGraph("response");
  const compile = () => generateManifest({ ...DEFAULT_SKILL_CONFIG, orchestration }, []);
  const consumer = compile().graph_topology.nodes
    .filter(node => node.type === "response")
    .find(node => node.id === "response")!;
  expect(consumer.data.input_mapping!.request).toBe(consumer.data.input_mapping!.other);

  const second = orchestration.editor!.dataConnections!.find(wire => wire.id === "data-link:other")!;
  second.targetHandle = dataPinId("input_mapping", "request");
  for (const sourceKey of ["request", "other"]) {
    second.sourceHandle = dataPinId("initialization_mapping", sourceKey);
    expect(compile).toThrow(DataConnectionValidationError);
    expect(compile).toThrow(/has multiple connections/);
  }

  orchestration.edges = [];
  expect(compile().graph_topology.nodes.map(node => node.id)).toEqual(["trigger"]);
});

test("Path Selectors reject invalid route IDs while allowing disconnected drafts", () => {
  const orchestration = invalidBranchRouteGraph("duplicate conditional IDs");
  const compile = () => generateManifest({ ...DEFAULT_SKILL_CONFIG, orchestration }, []);
  expect(compile).toThrow(GraphValidationError);
  expect(compile).toThrow(/route IDs must be unique/);

  orchestration.edges = orchestration.edges.filter(edge => edge.source !== "trigger");
  expect(compile().graph_topology.nodes.map(node => node.id)).toEqual(["trigger"]);
});

test("required inputs must be available while constants and drafts are preserved", () => {
  const orchestration = requiredInputGraph("response");
  const compile = () => generateManifest({ ...DEFAULT_SKILL_CONFIG, orchestration }, []);
  expect(compile).toThrow(GraphValidationError);
  expect(compile).toThrow(/Connect required inputs/);

  const consumer = orchestration.nodes.find(node => node.id === "response")!;
  consumer.data.input_mapping = { request: "request" };
  orchestration.editor!.dataConnections!.push({
    id: "data-link:request", source: "trigger", target: consumer.id,
    sourceHandle: dataPinId("initialization_mapping", "request"),
    targetHandle: dataPinId("input_mapping", "request"),
  });
  expect(compile).not.toThrow();

  orchestration.editor!.dataConnections!.pop();
  consumer.data.input_mapping = { request: { source: "constant", value: "fixed" } };
  expect(compile).not.toThrow();

  delete orchestration.editor;
  consumer.data.input_mapping = { request: "missing-producer" };
  expect(compile).toThrow(GraphValidationError);

  orchestration.edges = [];
  expect(compile().graph_topology.nodes.map(node => node.id)).toEqual(["trigger"]);
});

test("interrupt feedback flows through its persisted output wire", () => {
  const orchestration = requiredInputGraph("response");
  const response = orchestration.nodes.find(node => node.type === "response")!;
  response.data.inputs = [{ id: "approval", name: "approval", type: "string" }];
  response.data.input_mapping = { approval: "approval" };
  orchestration.nodes.push({ id: "approval-interrupt", type: "interrupt", position: { x: 200, y: 0 }, data: { label: "Approval" } });
  orchestration.edges = [
    { id: "pause", source: "trigger", target: "approval-interrupt" },
    { id: "resume", source: "approval-interrupt", target: "response" },
  ];
  orchestration.editor!.dataConnections = [{ id: "data-link:approval", source: "approval-interrupt", target: "response",
    sourceHandle: dataPinId("output_mapping", "human_input"), targetHandle: dataPinId("input_mapping", "approval") }];
  const compile = () => generateManifest({ ...DEFAULT_SKILL_CONFIG, orchestration }, []);
  const manifest = compile();
  expect(manifest.graph_topology.nodes.find(node => node.type === "response")!.data.input_mapping!.approval)
    .toMatch(/^__pin__:/);
  orchestration.edges = [{ id: "bypass", source: "trigger", target: "response" }];
  expect(compile).toThrow(DataConnectionValidationError);
  orchestration.edges.push({ id: "too-late", source: "response", target: "approval-interrupt" });
  expect(compile).toThrow(DataConnectionValidationError);
});

function fixture(): SkillConfig {
  const nodes: ManifestNode[] = [
    { id: "trigger", type: "trigger", position: { x: 0, y: 0 },
      data: { label: "Trigger", expected_payload: { value: "string" } } },
    { id: "response", type: "response", position: { x: 400, y: 0 },
      data: { label: "Response", inputs: [] } },
    { id: "draft", type: "response", position: { x: 400, y: 200 },
      data: { label: "Draft", inputs: [{ id: "input", name: "input", type: "number" }],
        input_mapping: { input: "value" } } },
  ];
  return {
    ...DEFAULT_SKILL_CONFIG,
    orchestration: {
      nodes,
      viewport: { x: 0, y: 0, zoom: 1 },
      edges: [{ id: "execute", source: "trigger", target: "response" }],
      editor: { dataConnections: [{
        id: "data-link:draft", source: "trigger", target: "draft",
        sourceHandle: dataPinId("initialization_mapping", "value"),
        targetHandle: dataPinId("input_mapping", "input"),
      }] },
    },
  };
}

test("disconnected draft wires do not prevent compilation of an active path", () => {
  const config = fixture();
  const manifest = generateManifest(config, []);
  expect(manifest.graph_topology.nodes.map(node => node.id)).toEqual(["trigger", "response"]);

  // Connecting the draft to execution must restore schema validation.
  config.orchestration!.edges = [{ id: "execute", source: "trigger", target: "draft" }];
  expect(() => generateManifest(config, [])).toThrow(/incompatible/);
});

test("stale pins are rejected only when their consumer is active", () => {
  const config = fixture();
  const orchestration = config.orchestration!;
  const trigger = orchestration.nodes.find(node => node.type === "trigger")!;
  const draft = orchestration.nodes.find(node => node.id === "draft")!;
  draft.data.inputs = [{ id: "input", name: "input", type: "string" }];
  trigger.data.expected_payload = {};

  expect(generateManifest(config, []).graph_topology.nodes.map(node => node.id))
    .toEqual(["trigger", "response"]);

  orchestration.edges = [{ id: "execute", source: "trigger", target: "draft" }];
  expect(() => generateManifest(config, [])).toThrow(DataConnectionValidationError);
});

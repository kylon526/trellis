import { test, expect } from "@playwright/test";
import type { ResponseManifestNode } from "@/src/features/authoring";
import {
  createResponseNode,
} from "@/src/features/execution/skills/runtime/nodes/response-node";
import type { NodeContext } from "@/src/features/execution/skills/runtime/types";

function responseNode(data: ResponseManifestNode["data"]): ResponseManifestNode {
  return { id: "response", type: "response", position: { x: 0, y: 0 }, data };
}

function context(node: ResponseManifestNode): NodeContext {
  return {
    manifest: {
      metadata: { skill_id: "mapping-test", description: "" },
      engine: { model: { model_name: "test", temperature: 0 }, system_prompt: "", state_schema: {} },
      engine_prompts: {}, resolved_skills: {}, resolved_mcp_servers: {},
      graph_topology: { nodes: [node], edges: [] },
    },
    runtimeMcpServers: {}, runtimeMcpHeaders: {}, edges: [],
    getLabel: () => "Response", globalPersona: "",
    fileExportHandler: async ({ format, sourceData }) => {
      exports.push({ format, sourceData });
      return `https://files.test/${exports.length}.${format}`;
    },
  };
}

const exports: Array<{ format: string; sourceData: unknown }> = [];
test.beforeEach(() => { exports.length = 0; });

test("responses return only connected inputs and preserve empty responses", async () => {
  const node = responseNode({ label: "Response", inputs: [] });
  await expect(createResponseNode(node, context(node))({ private_state: "hidden" }))
    .resolves.toEqual({ __final_payload__: {} });
});

test("connected response inputs preserve falsy values and fail for unavailable required values", async () => {
  const node = responseNode({ label: "Response", inputs: [
    { id: "count", name: "count", type: "number" },
    { id: "enabled", name: "enabled", type: "boolean" },
    { id: "note", name: "note", type: "string", optional: true },
  ], input_mapping: { count: "count_channel", enabled: "enabled_channel" } });
  const run = createResponseNode(node, context(node));
  await expect(run({ count_channel: 0, enabled_channel: false })).resolves.toEqual({
    __final_payload__: { count: 0, enabled: false, note: null },
  });
  await expect(run({ enabled_channel: false })).rejects.toThrow('Required Response input "count" was unavailable.');
});

test("saved formatting instructions no longer change the response", async () => {
  const node = responseNode({ label: "Response", custom_instructions: "Summarize in three bullet points.",
    inputs: [{ id: "summary", name: "summary", type: "string" }], input_mapping: { summary: "summary_channel" } });
  await expect(createResponseNode(node, context(node))({ summary_channel: "Raw text" }))
    .resolves.toEqual({ __final_payload__: { summary: "Raw text" } });
});

test("structured PDF exports go straight to the exporter without a layout model", async () => {
  const node = responseNode({ label: "Response", inputs: [], file_exports: [{ id: "report", name: "report" }],
    input_mapping: { report: "report_channel" } });
  const request = { format: "pdf", sourceData: { customer: "Avery", items: [{ sku: "A-1" }] }, layout_instructions: "Legacy, ignored" };
  await expect(createResponseNode(node, context(node))({ report_channel: request }))
    .resolves.toEqual({ __final_payload__: { report: "https://files.test/1.pdf" } });
  expect(exports).toEqual([{ format: "pdf", sourceData: { customer: "Avery", items: [{ sku: "A-1" }] } }]);
});

import { branchRouteHandle, type ToolDefinition, type OrchestrationConfig } from "@/src/features/authoring";
import { dataPinId } from "@/src/features/authoring/canvas/data-connections";

export const requiredInputKinds = ["response", "tool", "branch", "pack_object"] as const;

export function requiredInputGraph(
  kind: typeof requiredInputKinds[number],
  tool: ToolDefinition = { name: "Tool", description: "", prompt_template: "Use the request", input_schema: { request: "string" }, output_schema: {} }
): OrchestrationConfig {
  const graph: OrchestrationConfig = {
    nodes: [
      { id: "trigger", type: "trigger", position: { x: 0, y: 0 },
        data: { label: "Trigger", expected_payload: { request: "string" } } },
      { id: "response", type: "response", position: { x: 400, y: 0 },
        data: { label: "Response", inputs: [] } },
    ],
    edges: [{ id: "execute", source: "trigger", target: "response" }],
    editor: { dataConnections: [] },
    viewport: { x: 0, y: 0, zoom: 1 },
  };
  const input = { id: "request", name: "request", type: "string" as const };
  if (kind === "response") {
    graph.nodes[1].data.inputs = [input];
  } else if (kind === "tool") {
    graph.nodes.push({ id: "consumer", type: "tool", position: { x: 200, y: 0 },
      data: { label: "Tool", tool: structuredClone(tool), input_mapping: {} } });
    graph.edges = [
      { id: "start", source: "trigger", target: "consumer" },
      { id: "finish", source: "consumer", target: "response" },
    ];
  } else if (kind === "branch") {
    graph.nodes.push(
      { id: "consumer", type: "branch", position: { x: 200, y: 0 }, data: {
        label: "Path Selector", inputs: [input], input_mapping: {}, routes: [
          { id: "match", label: "Matches", criterion: [
            { type: "input", inputId: "request" }, { type: "text", value: " requests review" },
          ] },
          { id: "fallback", label: "Otherwise", criterion: [], fallback: true },
        ],
      } },
      { id: "fallback", type: "response", position: { x: 400, y: 200 },
        data: { label: "Fallback", inputs: [] } },
    );
    graph.edges = [
      { id: "start", source: "trigger", target: "consumer" },
      { id: "match", source: "consumer", sourceHandle: branchRouteHandle("match"), target: "response" },
      { id: "fallback", source: "consumer", sourceHandle: branchRouteHandle("fallback"), target: "fallback" },
    ];
  } else {
    graph.nodes.push({ id: "consumer", type: "pack_object", position: { x: 200, y: 0 },
      data: { label: "Pack Object", inputs: [input], input_mapping: {}, output_mapping: { object: "packed" } } });
    graph.nodes[1].data.inputs = [{ id: "result", name: "result", type: "object" }];
    graph.nodes[1].data.input_mapping = { result: "packed" };
    graph.editor!.dataConnections = [{ id: "data-link:result", source: "consumer", target: "response",
      sourceHandle: dataPinId("output_mapping", "object"), targetHandle: dataPinId("input_mapping", "result") }];
  }
  return graph;
}

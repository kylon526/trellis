import { dataPinId } from "@/src/features/authoring/canvas/data-connections";
import { requiredInputGraph } from "./requiredInputGraph";

export function dataInputWireGraph(kind: "response" | "pack_object") {
  const graph = requiredInputGraph(kind);
  const trigger = graph.nodes.find(node => node.type === "trigger")!;
  trigger.data.expected_payload = { request: "string", other: "string" };
  const consumer = graph.nodes
    .filter(node => node.type === "response" || node.type === "pack_object")
    .find(node => node.id === (kind === "response" ? "response" : "consumer"))!;
  consumer.data.inputs!.push({ id: "other", name: "other", type: "string" });
  graph.editor!.dataConnections!.push(...["request", "other"].map(key => ({
    id: `data-link:${key}`, source: "trigger", target: consumer.id,
    sourceHandle: dataPinId("initialization_mapping", "request"),
    targetHandle: dataPinId("input_mapping", key),
  })));
  return graph;
}

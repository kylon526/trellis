import { getFileExportInputs } from "../utility-values";
import type { NodeInputMapping } from "../input-mapping";
import { isNodeInputConstantBinding } from "../input-mapping";
import {
  getExecutionTopology,
  getUnavailableDataConnectionIds,
} from "../../execution/skills/runtime/execution-topology";
import { activeDataConnections, dataPinId } from "./data-connections";
import type { GraphSnapshot } from "./graph-editing";
import type { DataPinDefinition } from "./data-pin-definitions";

type RequiredInputPin = Pick<DataPinDefinition, "field" | "key" | "direction" | "descriptor">;

const hasConstantBinding = (value: unknown): boolean =>
  Array.isArray(value)
    ? value.length > 0 && value.every(isNodeInputConstantBinding)
    : isNodeInputConstantBinding(value);

export function getUnconnectedRequiredInputs(
  graph: GraphSnapshot,
  getPins: (nodeId: string) => RequiredInputPin[]
) {
  if (!graph.nodes.some(node => node.type === "trigger")) return [];

  const pins = new Map(graph.nodes.map(node => [node.id, getPins(node.id)]));
  const wires = activeDataConnections(graph).filter(wire =>
    pins.get(wire.source)?.some(pin =>
      pin.direction === "output" && dataPinId(pin.field, pin.key) === wire.sourceHandle
    )
  );
  const unavailableWireIds = getUnavailableDataConnectionIds(
    graph.nodes,
    graph.edges,
    wires
  );
  return getExecutionTopology(graph.nodes, graph.edges).nodes.flatMap(node =>
    node.type === "file_export" && getFileExportInputs(node.data).length === 0
      ? [{ nodeId: node.id, nodeLabel: node.data.label, inputKey: "Add content" }]
      : (pins.get(node.id) ?? [])
      .filter(pin => pin.direction === "input" && pin.descriptor && !pin.descriptor.optional &&
        !hasConstantBinding((node.data.input_mapping as NodeInputMapping | undefined)?.[pin.key]) &&
        !wires.some(wire =>
          !unavailableWireIds.has(wire.id) &&
          wire.target === node.id &&
          wire.targetHandle === dataPinId(pin.field, pin.key)
        ))
      .map(pin => ({ nodeId: node.id, nodeLabel: node.data.label, inputKey: pin.key }))
  );
}

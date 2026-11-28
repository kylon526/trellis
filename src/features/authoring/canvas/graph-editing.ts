import { objectSplitOutputKey } from "../object-split";
import { utilityValueOutputKey } from "../utility-values";
import type { ManifestNode, OrchestrationConfig } from "../manifest-types";
import { getInterruptMemoryKey } from "../interrupt-memory";
import { activeDataConnections, disconnectDataWire } from "./data-connections";

export type GraphSnapshot = Pick<OrchestrationConfig, "nodes" | "edges" | "editor">;

export function graphSnapshot(graph: GraphSnapshot): GraphSnapshot {
  return structuredClone({
    nodes: graph.nodes.map(({ id, type, position, data }) => {
      const clean = { ...data };
      delete clean.active;
      delete clean.inspectorSelected;
      delete clean.connectionDropTarget;
      return { id, type, position, data: clean } as ManifestNode;
    }),
    edges: graph.edges.map(({ id, source, target, sourceHandle, targetHandle, type, data }) => ({
      id,
      source,
      target,
      sourceHandle,
      targetHandle,
      type,
      data,
    })),
    editor: graph.editor,
  });
}

export class GraphHistory {
  private past: GraphSnapshot[] = [];
  private future: GraphSnapshot[] = [];
  private group: string | undefined;
  constructor(private present: GraphSnapshot) {}
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  commit(next: GraphSnapshot, group?: string) {
    const snapshot = graphSnapshot(next);
    if (JSON.stringify(snapshot) === JSON.stringify(this.present)) return;
    if (!group || group !== this.group) {
      this.past = [...this.past.slice(-99), this.present];
    }
    this.present = snapshot;
    this.future = [];
    this.group = group;
  }
  undo() {
    const previous = this.past.pop();
    if (!previous) return null;
    this.future.push(this.present);
    this.present = previous;
    this.group = undefined;
    return graphSnapshot(previous);
  }
  redo() {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(this.present);
    this.present = next;
    this.group = undefined;
    return graphSnapshot(next);
  }
}

/** Clipboard stays within this mounted skill; triggers cannot be duplicated. */
export function copyGraphSelection(graph: GraphSnapshot, ids: Set<string>): GraphSnapshot {
  const copiedIds = new Set(graph.nodes.filter(node => ids.has(node.id) && node.type !== "trigger").map(node => node.id));
  const wires = activeDataConnections(graph);
  // Disconnect against the complete graph so excluded producers can still be
  // resolved when clearing their bindings and generated input fields.
  const detached = wires.filter(wire => copiedIds.has(wire.target) && !copiedIds.has(wire.source))
    .reduce((next, wire) => disconnectDataWire(next, wire.id),
      graphSnapshot({ ...graph, editor: { dataConnections: wires } }));
  return graphSnapshot({
    nodes: detached.nodes.filter(node => copiedIds.has(node.id)),
    edges: detached.edges.filter(edge => copiedIds.has(edge.source) && copiedIds.has(edge.target)),
    editor: { dataConnections: activeDataConnections(detached).filter(wire => copiedIds.has(wire.source) && copiedIds.has(wire.target)) },
  });
}

export function pasteGraphSelection(clipboard: GraphSnapshot, existing: ManifestNode[], offset = 60): GraphSnapshot {
  const ids = new Map(clipboard.nodes.map(node => [node.id, `${node.type}_${crypto.randomUUID()}`]));
  const labels = new Set(existing.map(node => node.data.label));
  const interruptKeys = new Set(existing.filter(node => node.type === "interrupt").map(node => getInterruptMemoryKey(node.data.label, node.id)));
  const memoryRenames = new Map<string, string>();
  const nodes = clipboard.nodes.map(node => {
    let label = `${node.data.label} copy`;
    let suffix = 2;
    while (labels.has(label) || (node.type === "interrupt" && interruptKeys.has(getInterruptMemoryKey(label)))) {
      label = `${node.data.label} copy ${suffix++}`;
    }
    labels.add(label);
    if (node.type === "split_object") {
      for (const [property, path] of Object.entries(node.data.output_mapping ?? {})) {
        memoryRenames.set(path, objectSplitOutputKey(ids.get(node.id)!, property));
      }
    }
    if (node.type === "file_export") {
      const previous = node.data.output_mapping?.file;
      if (previous) memoryRenames.set(previous, utilityValueOutputKey(ids.get(node.id)!));
    }
    if (node.type === "pack_object") {
      const previous = node.data.output_mapping?.object;
      if (previous) memoryRenames.set(previous, utilityValueOutputKey(ids.get(node.id)!));
    }
    if (node.type === "constant_value" || node.type === "build_array") {
      const previous = node.data.output_mapping?.value;
      if (previous) memoryRenames.set(previous, utilityValueOutputKey(ids.get(node.id)!));
    }
    if (node.type === "interrupt") {
      const key = getInterruptMemoryKey(label, ids.get(node.id)!);
      interruptKeys.add(key);
      memoryRenames.set(getInterruptMemoryKey(node.data.label, node.id), key);
    }
    return { ...node, id: ids.get(node.id)!, position: { x: node.position.x + offset, y: node.position.y + offset }, data: structuredClone({ ...node.data, label }) } as ManifestNode;
  });
  // Remap only memory references, never literal strings in constant bindings.
  const renameBinding = (value: unknown): unknown => {
    if (typeof value === "string") {
      for (const [before, after] of memoryRenames) {
        if (value === before || value.startsWith(`${before}.`)) return after + value.slice(before.length);
      }
    }
    return Array.isArray(value) ? value.map(renameBinding) : value;
  };
  for (const node of nodes) {
    for (const field of ["input_mapping", "output_mapping", "initialization_mapping"]) {
      const mapping = node.data[field];
      if (mapping && typeof mapping === "object" && !Array.isArray(mapping)) {
        node.data[field] = Object.fromEntries(Object.entries(mapping).map(([key, value]) => [key, renameBinding(value)]));
      }
    }
  }
  return {
    nodes,
    edges: clipboard.edges.map(edge => ({ ...edge, id: `edge_${crypto.randomUUID()}`, source: ids.get(edge.source)!, target: ids.get(edge.target)! })),
    editor: { dataConnections: (clipboard.editor?.dataConnections ?? []).map(wire => ({ ...wire, id: `data-link:${crypto.randomUUID()}`, source: ids.get(wire.source)!, target: ids.get(wire.target)! })) },
  };
}

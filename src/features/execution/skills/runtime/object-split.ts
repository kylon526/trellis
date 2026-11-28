import { getFileExportInputs } from "@/src/features/authoring";
import type { ManifestNode, NodeInputBinding } from "@/src/features/authoring";
import type { GraphState } from "./types";
import { PRESENT_PROJECTED_INPUTS, resolveNodeInputMapping } from "./input-mapping";

/** Resolve data-only utility outputs afresh for each consumer. */
export function resolveObjectSplitInputs(nodes: ManifestNode[], consumer: ManifestNode, state: GraphState): GraphState {
  let projected = state;
  const setProjectedValue = (path: string, value: unknown, present = value !== undefined) => {
    if (projected === state) projected = { ...state };
    Object.defineProperty(projected, path, { value, enumerable: true, configurable: true, writable: true });
    if (!present) return;
    const existing = (projected as GraphState & { [PRESENT_PROJECTED_INPUTS]?: Set<string> })[PRESENT_PROJECTED_INPUTS];
    if (existing?.has(path)) return;
    Object.defineProperty(projected, PRESENT_PROJECTED_INPUTS, {
      value: new Set([...(existing ?? []), path]), configurable: true,
    });
  };
  const producers = new Map<string, Extract<ManifestNode, { type: "split_object" | "pack_object" | "constant_value" | "build_array" | "file_export" }>>();
  for (const node of nodes) {
    if (node.type !== "split_object" && node.type !== "pack_object" && node.type !== "constant_value" && node.type !== "build_array" && node.type !== "file_export") continue;
    for (const path of Object.values(node.data.output_mapping ?? {})) producers.set(path, node);
  }
  const visiting = new Set<string>();
  const resolved = new Set<string>();
  const resolve = (path: string) => {
    const node = producers.get(path);
    if (!node || resolved.has(path)) return;
    if (visiting.has(path)) throw new Error(`Data utility cycle at ${node.data.label}.`);
    visiting.add(path);
    if (node.type === "file_export") {
      const inputs = getFileExportInputs(node.data);
      if (!inputs.length) throw new Error(`${node.data.label}: connect a file content input.`);
      const entries = inputs.map(input => {
        const binding = node.data.input_mapping?.[input.id];
        for (const reference of Array.isArray(binding) ? binding : [binding]) {
          if (typeof reference === "string") resolve(reference);
        }
        const value = typeof binding === "string"
          ? { found: projected[binding] !== undefined, value: projected[binding] }
          : resolveNodeInputMapping(binding, projected);
        if (!value.found) throw new Error(`${node.data.label}: file content input ${input.name} is missing.`);
        return [input.name, value.value] as const;
      });
      setProjectedValue(path, {
        format: node.data.format ?? "pdf",
        sourceData: entries.length === 1 ? entries[0][1] : Object.fromEntries(entries),
      });
      visiting.delete(path);
      resolved.add(path);
      return;
    }
    if (node.type === "pack_object") {
      const value: Record<string, unknown> = {};
      for (const input of node.data.inputs ?? []) {
        const binding = node.data.input_mapping?.[input.id];
        if (typeof binding !== "string" || !binding) {
          throw new Error(`${node.data.label}: connect object property ${input.name}.`);
        }
        resolve(binding);
        const resolvedInput = resolveNodeInputMapping(binding, projected);
        if (!resolvedInput.found) {
          throw new Error(`${node.data.label}: object property ${input.name} is missing.`);
        }
        value[input.name] = structuredClone(resolvedInput.value);
      }
      setProjectedValue(path, value);
      visiting.delete(path);
      resolved.add(path);
      return;
    }
    if (node.type === "constant_value" || node.type === "build_array") {
      let value: unknown = node.type === "constant_value"
        ? (node.data.value === undefined ? "" : node.data.value)
        : (node.data.items ?? []).map((item, index) => {
          const binding = node.data.input_mapping?.[item.id];
          if (typeof binding !== "string" || !binding) {
            throw new Error(`${node.data.label}: connect array input ${item.name || index + 1}.`);
          }
          resolve(binding);
          const resolved = resolveNodeInputMapping(binding, projected);
          if (!resolved.found) throw new Error(`${node.data.label}: array input ${item.name || index + 1} is missing.`);
          return structuredClone(resolved.value);
        });
      if (node.type === "constant_value") {
        value = structuredClone(value);
      }
      setProjectedValue(path, value);
      visiting.delete(path);
      resolved.add(path);
      return;
    }
    const binding = node.data.input_mapping?.object;
    if (typeof binding !== "string" || !binding) throw new Error(`${node.data.label}: connect an object input.`);
    resolve(binding);
    const input = resolveNodeInputMapping(binding, projected);
    if (!input.found || typeof input.value !== "object" || input.value === null || Array.isArray(input.value)) {
      throw new Error(`${node.data.label}: expected an object input.`);
    }
    const property = Object.entries(node.data.output_mapping ?? {}).find(([, output]) => output === path)![0];
    if (!Object.hasOwn(node.data.properties ?? {}, property)) throw new Error(`${node.data.label}: unknown property ${property}.`);
    // Missing properties must clear previous values; inherited properties are never exposed.
    const hasProperty = Object.hasOwn(input.value, property);
    setProjectedValue(path, hasProperty ? (input.value as Record<string, unknown>)[property] : undefined, hasProperty);
    visiting.delete(path);
    resolved.add(path);
  };
  for (const binding of Object.values(consumer.data.input_mapping ?? {}).flat() as NodeInputBinding[]) {
    if (typeof binding === "string") resolve(binding);
  }
  return projected;
}

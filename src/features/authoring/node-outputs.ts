import type { ManifestNode, StructuredSchemaDefinition } from "./manifest-types";

/** Output types authors can pick on the node; new outputs are always required. */
export const OUTPUT_PIN_TYPES = [
  "string", "number", "boolean", "object",
  "array<string>", "array<number>", "array<boolean>", "array<object>",
] as const;

export function schemaTypeLabel(value: unknown) {
  if (Array.isArray(value)) return "array<object>";
  if (value && typeof value === "object") return "object";
  return String(value ?? "string").replace(/\?$/, "");
}

/** Adds (previousKey null), renames, or retypes one field in place, preserving its position, optional marker, and nested schema. */
export function setSchemaOutput(
  schema: Record<string, unknown>, previousKey: string | null, key: string, type: string
): Record<string, unknown> {
  const entries = Object.entries(schema);
  const value = (previous: unknown) =>
    previous !== undefined && schemaTypeLabel(previous) === type ? previous : type;
  return previousKey === null
    ? Object.fromEntries([...entries, [key, type]])
    : Object.fromEntries(entries.map(([name, previous]) =>
      name === previousKey ? [key, value(previous)] : [name, previous]));
}

export function removeSchemaOutput(schema: Record<string, unknown>, key: string) {
  const next = { ...schema };
  delete next[key];
  return next;
}

export type EditableOutputField = "output_mapping" | "initialization_mapping";

/** Nodes whose output pins are authored directly on the node: Tool outputs and Trigger payload fields. */
export function getEditableOutputs(
  node: ManifestNode | undefined
): { field: EditableOutputField; schema: Record<string, unknown> } | undefined {
  if (node?.type === "tool" && node.data.tool) {
    return { field: "output_mapping", schema: node.data.tool.output_schema ?? {} };
  }
  if (node?.type === "trigger") {
    return { field: "initialization_mapping", schema: node.data.expected_payload ?? {} };
  }
  return undefined;
}

export function withEditableOutputs(node: ManifestNode, schema: Record<string, unknown>): ManifestNode {
  if (node.type === "tool" && node.data.tool) {
    return { ...node, data: { ...node.data, tool: { ...node.data.tool, output_schema: schema } } };
  }
  if (node.type === "trigger") {
    const mapping = node.data.initialization_mapping ?? {};
    // Each payload field initializes the state key of the same name unless it was remapped.
    const initialization_mapping = Object.fromEntries(Object.keys(schema).map(key => [key, mapping[key] || key]));
    return {
      ...node,
      data: { ...node.data, expected_payload: schema as StructuredSchemaDefinition, initialization_mapping },
    };
  }
  return node;
}

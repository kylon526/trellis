import type { BranchInputDefinition, FileExportNodeData, ManifestNode } from "./manifest-types";

export const utilityValueOutputKey = (nodeId: string) => `value_${nodeId}`;
export const FILE_EXPORT_ADD_CONTENT_ID = "__file_export_add_content__";
export const RESPONSE_ADD_FILE_EXPORT_ID = "__response_add_file_export__";
export const RESPONSE_ADD_INPUT_ID = "__response_add_input__";
export const INTERRUPT_ADD_INPUT_ID = "__interrupt_add_input__";
export const PACK_OBJECT_ADD_INPUT_ID = "__pack_object_add_input__";
export const BUILD_ARRAY_ADD_INPUT_ID = "__build_array_add_input__";

export function getFileExportInputs(data: FileExportNodeData): BranchInputDefinition[] {
  return data.inputs ?? [];
}

/** Data-only utility dependencies are retained only when an executable consumer uses them. */
export function getDataUtilityDependencies(nodes: ManifestNode[], consumers: ManifestNode[]) {
  const producers = new Map<string, ManifestNode>();
  for (const node of nodes) {
    if (!["split_object", "pack_object", "constant_value", "build_array", "file_export"].includes(node.type)) continue;
    for (const path of Object.values(node.data.output_mapping ?? {})) producers.set(path, node);
  }
  const required = new Map<string, ManifestNode>();
  const visit = (node: ManifestNode) => {
    const bindings = Object.values(node.data.input_mapping ?? {}).flat();
    for (const binding of bindings) {
      const producer = typeof binding === "string" ? producers.get(binding) : undefined;
      if (!producer || required.has(producer.id)) continue;
      required.set(producer.id, producer);
      visit(producer);
    }
  };
  consumers.forEach(visit);
  return [...required.values()];
}

import type {
  CanvasNodeType,
  BuildArrayNodeData,
  FileExportNodeData,
  BranchNodeData,
  ConstantValueNodeData,
  PackObjectNodeData,
  SplitObjectNodeData,
  InterruptNodeData,
  MCPNodeData,
  ResponseNodeData,
  ToolNodeData,
  TriggerNodeData,
} from "@/src/features/authoring";
import type { MCPServerConfig } from "@/src/features/capabilities";
import type { ToolDefinition } from "../manifest-types";
import { getInterruptMemoryKey } from "@/src/features/authoring";
import { createDefaultBranchData } from "@/src/features/authoring";
import { copyToolDefinition } from "../tool-definitions";

export type PendingCanvasNodeDraft = {
  type: CanvasNodeType;
  position: { x: number; y: number };
  tool?: ToolDefinition;
  server?: Pick<MCPServerConfig, "id" | "name">;
};

export type CanvasNodeDraftData =
  | FileExportNodeData
  | SplitObjectNodeData
  | ConstantValueNodeData
  | PackObjectNodeData
  | BuildArrayNodeData
  | BranchNodeData
  | TriggerNodeData
  | ResponseNodeData
  | ToolNodeData
  | InterruptNodeData
  | MCPNodeData;

export function resolveCanvasNodeLabel(
  inputLabel: string,
  fallbackLabel: string
) {
  return inputLabel.trim() || fallbackLabel;
}

const UTILITY_OUTPUT_LABELS = {
  file_export: { node: "Export File", output: "file" },
  constant_value: { node: "Constant", output: "constant" },
  build_array: { node: "Build Array", output: "array" },
  pack_object: { node: "Pack Object", output: "object" },
} as const;

export function getUtilityNodeOutputLabel(
  type: CanvasNodeType,
  nodeLabel: string,
) {
  if (!(type in UTILITY_OUTPUT_LABELS)) return undefined;
  const labels = UTILITY_OUTPUT_LABELS[
    type as keyof typeof UTILITY_OUTPUT_LABELS
  ];
  return nodeLabel === labels.node ? labels.output : nodeLabel.toLowerCase();
}

export function buildCanvasNodeDraftData(
  draft: PendingCanvasNodeDraft,
  label: string
): CanvasNodeDraftData {
  const normalizedLabel = resolveCanvasNodeLabel(label, draft.type);

  switch (draft.type) {
    case "file_export":
      return { label: normalizedLabel, format: "pdf", inputs: [], input_mapping: {}, output_mapping: {} };
    case "constant_value":
      return { label: normalizedLabel, value_type: "string", value: "", output_mapping: {} };
    case "build_array":
      return { label: normalizedLabel, items: [], input_mapping: {}, output_mapping: {} };
    case "split_object":
      return { label: normalizedLabel, properties: {}, input_mapping: {}, output_mapping: {} };
    case "pack_object":
      return { label: normalizedLabel, inputs: [], input_mapping: {}, output_mapping: {} };
    case "tool":
      return {
        label: normalizedLabel,
        tool: copyToolDefinition(draft.tool ?? { name: normalizedLabel, description: "", prompt_template: "", input_schema: {}, output_schema: {} }),
        description: draft.tool?.description,
        input_mapping: {},
        output_mapping: Object.keys(draft.tool?.output_schema || {}).reduce(
          (mapping, outputKey) => ({ ...mapping, [outputKey]: outputKey }),
          {} as Record<string, string>
        ),
      };
    case "mcp_node":
      return {
        label: normalizedLabel,
        serverId: draft.server?.id,
        toolName: "",
        input_mapping: {},
        output_mapping: { mcp_response: "mcp_response" },
      };
    case "trigger":
      return {
        label: normalizedLabel,
        expected_payload: {},
        initialization_mapping: {},
      };
    case "response":
      return {
        label: normalizedLabel,
        inputs: [],
        input_mapping: {},
        file_exports: [],
      };
    case "interrupt":
      return {
        label: normalizedLabel,
        output_mapping: {
          human_input: getInterruptMemoryKey(normalizedLabel),
        },
      };
    case "branch":
      return createDefaultBranchData(normalizedLabel);
    default:
      return {
        label: normalizedLabel,
      } as CanvasNodeDraftData;
  }
}

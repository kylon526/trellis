import type { MCPServerConfig } from "@/src/features/capabilities";
import type { ModelConfig } from "./types";
import type { NodeInputConstantValue, NodeInputMapping } from "./input-mapping";

export type {
  NodeInputBinding,
  NodeInputConstantBinding,
  NodeInputConstantValue,
  NodeInputMapping,
  NodeInputMappingValue,
} from "./input-mapping";

export type SchemaPrimitiveHint = string;

export interface StructuredSchemaDefinition {
  [key: string]:
    | SchemaPrimitiveHint
    | StructuredSchemaDefinition
    | [StructuredSchemaDefinition];
}

export type StructuredSchemaValue = StructuredSchemaDefinition[string];

export type NodeOutputMapping = Record<string, string>;

export interface CustomMcpHeader {
  key: string;
  required: boolean;
}

export type CanvasNodeType =
  | "trigger"
  | "response"
  | "branch"
  | "tool"
  | "interrupt"
  | "mcp_node"
  | "split_object"
  | "pack_object"
  | "constant_value"
  | "build_array"
  | "file_export";

export interface CanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface CanvasPosition {
  x: number;
  y: number;
}

export interface TriggerNodeData extends Record<string, unknown> {
  label: string;
  expected_payload?: StructuredSchemaDefinition;
  initialization_mapping?: Record<string, string>;
  custom_mcp_headers?: CustomMcpHeader[];
  custom_instructions?: string;
  active?: boolean;
}

export type FileExportFormat = "pdf" | "csv" | "txt" | "md";

export interface ResponseNodeData extends Record<string, unknown> {
  label: string;
  inputs?: BranchInputDefinition[];
  file_exports?: BuildArrayItem[];
  input_mapping?: NodeInputMapping;
  active?: boolean;
}

export interface ToolNodeData extends Record<string, unknown> {
  label: string;
  tool?: ToolDefinition;
  /** Absent/null inherits the complete Skill model configuration. */
  model?: ModelConfig | null;
  description?: string;
  input_mapping?: NodeInputMapping;
  output_mapping?: NodeOutputMapping;
  active?: boolean;
}

export interface ToolDefinition {
  name: string;
  description: string;
  prompt_template: string;
  input_schema: Record<string, unknown>;
  output_schema: Record<string, unknown>;
}

export interface InterruptNodeData extends Record<string, unknown> {
  label: string;
  /** Named values connected through the node's Add input pin, for use in `prompt`. */
  inputs?: BranchInputDefinition[];
  input_mapping?: NodeInputMapping;
  /** The author-written message shown while the run waits for human input. */
  prompt?: BranchTemplateSegment[];
  output_mapping?: NodeOutputMapping;
  /** Legacy free-text request; shown verbatim when no `prompt` has been written. */
  custom_instructions?: string;
  active?: boolean;
}

export type BranchInputType =
  | "unknown"
  | "string"
  | "number"
  | "integer"
  | "boolean"
  | "object"
  | "array<string>"
  | "array<number>"
  | "array<integer>"
  | "array<boolean>"
  | "array<object>";

export interface BranchInputDefinition {
  id: string;
  name: string;
  type: BranchInputType;
  optional?: boolean;
}

export type BranchTemplateSegment =
  | { type: "text"; value: string }
  | { type: "input"; inputId: string };

export interface BranchRouteDefinition {
  id: string;
  label: string;
  criterion: BranchTemplateSegment[];
  fallback?: boolean;
}

export interface BranchNodeData extends Record<string, unknown> {
  label: string;
  inputs?: BranchInputDefinition[];
  input_mapping?: NodeInputMapping;
  routes?: BranchRouteDefinition[];
  active?: boolean;
}

export interface MCPNodeData extends Record<string, unknown> {
  label: string;
  serverId?: string;
  toolName?: string;
  input_mapping?: NodeInputMapping;
  output_mapping?: NodeOutputMapping;
  custom_mcp_headers?: CustomMcpHeader[];
  active?: boolean;
}

export interface SplitObjectNodeData extends Record<string, unknown> {
  label: string;
  input_mapping?: NodeInputMapping;
  output_mapping?: NodeOutputMapping;
  properties?: StructuredSchemaDefinition;
}

export interface PackObjectNodeData extends Record<string, unknown> {
  label: string;
  inputs?: BranchInputDefinition[];
  input_mapping?: NodeInputMapping;
  output_mapping?: NodeOutputMapping;
}

export type UtilityValueType =
  | "string"
  | "number"
  | "boolean"
  | "object";

export interface BuildArrayItem {
  id: string;
  name: string;
}

export interface ConstantValueNodeData extends Record<string, unknown> {
  label: string;
  value_type?: UtilityValueType;
  value?: NodeInputConstantValue;
  output_mapping?: NodeOutputMapping;
}

export interface BuildArrayNodeData extends Record<string, unknown> {
  label: string;
  item_type?: UtilityValueType;
  items?: BuildArrayItem[];
  input_mapping?: NodeInputMapping;
  output_mapping?: NodeOutputMapping;
}

export interface FileExportNodeData extends Record<string, unknown> {
  label: string;
  inputs?: BranchInputDefinition[];
  format?: FileExportFormat;
  input_mapping?: NodeInputMapping;
  output_mapping?: NodeOutputMapping;
}

export type CanvasNodeData =
  | FileExportNodeData
  | SplitObjectNodeData
  | PackObjectNodeData
  | ConstantValueNodeData
  | BuildArrayNodeData
  | TriggerNodeData
  | ResponseNodeData
  | BranchNodeData
  | ToolNodeData
  | InterruptNodeData
  | MCPNodeData;

interface CanvasNodeBase<
  TType extends CanvasNodeType,
  TData extends CanvasNodeData,
> {
  id: string;
  type: TType;
  position: CanvasPosition;
  data: TData;
}

export type TriggerManifestNode = CanvasNodeBase<"trigger", TriggerNodeData>;
export type ResponseManifestNode = CanvasNodeBase<"response", ResponseNodeData>;
export type BranchManifestNode = CanvasNodeBase<"branch", BranchNodeData>;
export type ToolManifestNode = CanvasNodeBase<"tool", ToolNodeData>;
export type InterruptManifestNode = CanvasNodeBase<
  "interrupt",
  InterruptNodeData
>;
export type MCPManifestNode = CanvasNodeBase<"mcp_node", MCPNodeData>;

export type SplitObjectManifestNode = CanvasNodeBase<"split_object", SplitObjectNodeData>;
export type PackObjectManifestNode = CanvasNodeBase<"pack_object", PackObjectNodeData>;
export type ConstantValueManifestNode = CanvasNodeBase<"constant_value", ConstantValueNodeData>;
export type BuildArrayManifestNode = CanvasNodeBase<"build_array", BuildArrayNodeData>;

export type FileExportManifestNode = CanvasNodeBase<"file_export", FileExportNodeData>;

export type ManifestNode =
  | FileExportManifestNode
  | SplitObjectManifestNode
  | PackObjectManifestNode
  | ConstantValueManifestNode
  | BuildArrayManifestNode
  | TriggerManifestNode
  | ResponseManifestNode
  | BranchManifestNode
  | ToolManifestNode
  | InterruptManifestNode
  | MCPManifestNode;

export interface ManifestEdge {
  id: string;
  type?: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
  data?: {
    label?: string;
    shift?: number;
  };
  animated?: boolean;
  style?: Record<string, unknown>;
}

export interface OrchestrationConfig {
  nodes: ManifestNode[];
  edges: ManifestEdge[];
  viewport: CanvasViewport;
  editor?: {
    dataConnections?: CanvasDataConnection[];
  };
}

/**
 * Data wires are the authoring source of truth. Manifest compilation turns
 * each connected source pin into a private runtime channel and rewrites node mappings.
 */
export interface CanvasDataConnection {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
}

export type ResolvedSkillManifestConfig = Pick<
  ToolDefinition,
  "name" | "prompt_template" | "input_schema" | "output_schema"
> & { model?: ModelConfig };

export type ResolvedServerManifestConfig = Pick<
  MCPServerConfig,
  "name" | "url" | "auth_type"
>;

export interface CompiledManifestShape<
  TResolvedSkill = ResolvedSkillManifestConfig,
  TResolvedServer = ResolvedServerManifestConfig,
> {
  metadata: {
    skill_id: string;
    description: string;
  };
  engine: {
    model: Pick<ModelConfig, "model_name" | "temperature"> &
      Partial<Pick<ModelConfig, "reasoning_effort" | "max_tokens" | "provider">>;
    system_prompt: string;
    /** Checkpointed workflow state. */
    state_schema: Record<string, string>;
    /** Compiler-owned channels used to checkpoint pin dataflow and runtime state. */
    internal_state_schema?: Record<string, string>;
  };
  engine_prompts: Record<string, string>;
  resolved_skills: Record<string, TResolvedSkill>;
  resolved_mcp_servers: Record<string, TResolvedServer>;
  graph_topology: {
    nodes: ManifestNode[];
    edges: ManifestEdge[];
  };
}

export function isStructuredSchemaDefinition(
  value: unknown
): value is StructuredSchemaDefinition {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  return Object.values(value).every((entry) => {
    if (typeof entry === "string") {
      return true;
    }

    if (Array.isArray(entry)) {
      return entry.length === 1 && isStructuredSchemaDefinition(entry[0]);
    }

    return isStructuredSchemaDefinition(entry);
  });
}

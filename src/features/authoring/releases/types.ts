import type { AgentConfig, CompiledManifestShape, ModelConfig, SkillConfig, SkillReleaseBinding, StructuredSchemaDefinition } from "@/src/features/authoring";
import type { McpJsonSchema } from "@/src/features/capabilities";
import type { mcpDefinition } from "@/src/features/capabilities";

export type FrozenModelAdapter = {
  provider: string; modelName: string; useResponsesApi: boolean;
  reasoning: { effort: string }; maxTokens?: number;
};
export type FrozenMcpAction = {
  connection_id: string; action_name: string;
  input_schema: McpJsonSchema; output_schema?: McpJsonSchema;
};
export type SkillReleaseManifest = CompiledManifestShape & {
  snapshot_schema_version: 1; compiler_contract_version: 1;
  effective_models: { skill: FrozenModelAdapter; tools: Record<string, FrozenModelAdapter> };
  mcp_actions: Record<string, FrozenMcpAction>;
  connection_definitions: Record<string, ReturnType<typeof mcpDefinition>>;
  persistence: SkillConfig["persistence"] | null;
  interrupts: unknown; custom_types: unknown;
};
export type ReleaseMetadata = {
  id: string; project_id: string; version: number; source_revision: number;
  snapshot_schema_version: number; content_hash: string;
  created_at: string; created_by: string; changelog: string; release_notes: string;
};
export type SkillRelease = ReleaseMetadata & {
  skill_id: string; compiler_contract_version: number;
  source_json: SkillConfig;
  execution_manifest_json: SkillReleaseManifest;
};
export type WorkingSkill = SkillConfig & { draft_revision: number; next_release_version: number };
export type ReleaseRequest = { expectedRevision: number; changelog: string; releaseNotes: string };
export type CapturedModel = { config: ModelConfig; adapter: FrozenModelAdapter };
export type AgentReleaseSnapshot = {
  schema_version: 1;
  source: AgentConfig;
  skill_bindings: Array<SkillReleaseBinding & { ordinal: number }>;
  connection_ids: string[];
  model_profiles: Record<"default" | "fast" | "reasoning", CapturedModel & { system_prompt: string }>;
  final_response: { system_prompt: string; user_template: string };
  skill_tools: Array<SkillReleaseBinding & { name: string; description: string; input_schema: StructuredSchemaDefinition }>;
};
export type AgentRelease = ReleaseMetadata & { agent_id: string; snapshot_json: AgentReleaseSnapshot };
export type WorkingAgent = AgentConfig & { draft_revision: number; next_release_version: number };

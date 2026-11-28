import type {
  CompiledManifestShape,
  OrchestrationConfig,
} from "./manifest-types";
import type { SkillReleaseBinding } from "./skill-release-bindings";

export type ReasoningEffort =
  | "none"
  | "low"
  | "medium"
  | "high"
  | "xhigh"
  | "max";

export interface ModelConfig {
  provider: string;
  model_name: string;
  reasoning_effort: ReasoningEffort;
  temperature: number;
  max_tokens: number;
}

export interface PersistenceConfig {
  checkpointer: string;
  ttl_seconds: number;
  store_ttl: number;
}

export interface SkillConfig {
  id: string;
  project_id: string;
  name: string;
  description: string;
  tags?: string[];
  model: ModelConfig;
  mcp_servers: string[];
  system_prompt: string;
  state_schema: Record<string, string>;
  persistence?: PersistenceConfig;
  orchestration?: OrchestrationConfig;
  compiled_manifest?: CompiledManifestShape;
  draft_revision?: number;
}

export interface AgentConfig {
  id: string;
  project_id: string;
  name: string;
  description: string;
  tags?: string[];
  skills: string[];
  system_prompt?: string;
  model?: ModelConfig | null;
  skill_releases?: SkillReleaseBinding[];
  draft_revision?: number;
}

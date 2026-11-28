import type { AgentConfig, ModelConfig, ReasoningEffort } from "./types";
import { DEFAULT_MODELS, getCompatibleReasoningEffort, getSupportedModel, ModelConfigError } from "./model-registry";

export const DEFAULT_MODEL_PROVIDER = "openai";
export const SKILL_MODEL_NAME = DEFAULT_MODELS.skill;
export const SKILL_MODEL_LABEL = getSupportedModel(SKILL_MODEL_NAME).label;
export const DEFAULT_REASONING_EFFORT: ReasoningEffort = "none";
export const DEFAULT_MODEL_TEMPERATURE = 0.7;
export const DEFAULT_MODEL_MAX_TOKENS = 4096;

export const REASONING_EFFORT_OPTIONS: Array<{
  id: ReasoningEffort;
  label: string;
}> = [
  { id: "none", label: "None (default)" },
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
  { id: "xhigh", label: "Extra high" },
  { id: "max", label: "Max" },
];

export function isReasoningEffort(value: unknown): value is ReasoningEffort {
  return REASONING_EFFORT_OPTIONS.some((option) => option.id === value);
}

export function createDefaultModelConfig(
  overrides: Partial<ModelConfig> = {}
): ModelConfig {
  if (!overrides || typeof overrides !== "object" || Array.isArray(overrides)) throw new ModelConfigError("Model configuration must be an object.");
  const model = getSupportedModel(overrides.model_name ?? SKILL_MODEL_NAME);
  if (overrides.provider !== undefined && overrides.provider !== model.provider) throw new ModelConfigError("Only the supported OpenAI provider is available.");
  const effort = getCompatibleReasoningEffort(model, overrides.reasoning_effort ?? DEFAULT_REASONING_EFFORT);
  if (!model.reasoning.includes(effort)) throw new ModelConfigError(`${model.label} does not support reasoning effort ${effort}.`);
  const temperature = overrides.temperature ?? DEFAULT_MODEL_TEMPERATURE;
  const maxTokens = overrides.max_tokens ?? DEFAULT_MODEL_MAX_TOKENS;
  if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) throw new ModelConfigError("Temperature must be between 0 and 2.");
  if (!Number.isSafeInteger(maxTokens) || maxTokens < 1 || maxTokens > model.maxOutputTokens) throw new ModelConfigError(`Maximum output tokens must be between 1 and ${model.maxOutputTokens}.`);
  return {
    provider: model.provider,
    model_name: model.id,
    reasoning_effort: effort,
    temperature,
    max_tokens: maxTokens,
  };
}

export function resolveAgentModel(agent: Pick<AgentConfig, "model">, strategy: "fast" | "reasoning" = "reasoning"): ModelConfig {
  return createDefaultModelConfig({
    model_name: DEFAULT_MODELS.agent,
    reasoning_effort: strategy === "fast" ? "none" : "high",
    ...agent.model,
    ...(strategy === "fast" ? { reasoning_effort: "none" as const } : {}),
  });
}

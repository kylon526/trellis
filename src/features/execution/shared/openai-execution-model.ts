import { DEFAULT_MODELS, getCompatibleReasoningEffort, getSupportedModel, ModelConfigError, type ModelConfig, type ReasoningEffort } from "@/src/features/authoring";
import type { ModelSettings } from "./openai-responses";
import type { ChatOpenAIFields } from "@langchain/openai";

type SdkReasoningEffort = NonNullable<
  NonNullable<ChatOpenAIFields["reasoning"]>["effort"]
>;

export const FAST_MODE_MODEL_NAME = DEFAULT_MODELS.agent;
export const FAST_MODE_REASONING_EFFORT = "none" as const;

export function isResponsesExecutionModel(modelName?: string | null) {
  return typeof modelName === "string" && getSupportedModel(modelName).api === "responses";
}

export function getExecutionModelOptions(
  modelName?: string | null,
  temperature?: number,
  requestedReasoningEffort: ReasoningEffort = "high",
  maxTokens?: number
) {
  const model = getSupportedModel(modelName || DEFAULT_MODELS.skill);
  const reasoningEffort = getCompatibleReasoningEffort(model, requestedReasoningEffort);
  if (!model.reasoning.includes(reasoningEffort)) throw new ModelConfigError(`Unsupported reasoning effort for ${model.id}.`);
  if (maxTokens !== undefined && (!Number.isSafeInteger(maxTokens) || maxTokens < 1 || maxTokens > model.maxOutputTokens)) throw new ModelConfigError("Invalid model output token limit.");

  return {
    useResponsesApi: true,
    ...(maxTokens === undefined ? {} : { maxTokens }),
    // The API supports `max` for GPT-6 models, but this SDK version's type has not
    // added it yet. Keep the compatibility cast isolated to the SDK boundary.
    reasoning: { effort: reasoningEffort as SdkReasoningEffort },
  };
}

/** Direct-adapter settings for a working (unreleased) model configuration. */
export function getModelSettings(config: ModelConfig): ModelSettings {
  const options = getExecutionModelOptions(config.model_name, config.temperature, config.reasoning_effort, config.max_tokens);
  return {
    modelName: config.model_name,
    reasoningEffort: options.reasoning.effort,
    ...(options.maxTokens === undefined ? {} : { maxTokens: options.maxTokens }),
  };
}

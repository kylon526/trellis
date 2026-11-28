import { ChatOpenAI, type ChatOpenAIFields } from "@langchain/openai";
import { getCompatibleReasoningEffort, getSupportedModel, isReasoningEffort, resolveModelId, type FrozenModelAdapter } from "@/src/features/authoring";
import { ReleaseError } from "@/src/features/authoring/releases";
import type { ModelSettings } from "./openai-responses";

// Captured adapters bypass the mutable supported-model registry and defaults,
// except that retired model IDs run on their registry replacements.
export function resolveFrozenAdapter(adapter: FrozenModelAdapter): FrozenModelAdapter {
  const modelName = adapter?.modelName ? resolveModelId(adapter.modelName) : adapter?.modelName;
  if (!adapter || modelName === adapter.modelName) return adapter;
  const effort = adapter.reasoning?.effort;
  return { ...adapter, modelName, reasoning: { ...adapter.reasoning,
    effort: isReasoningEffort(effort) ? getCompatibleReasoningEffort(getSupportedModel(modelName), effort) : effort } };
}

function resolveSupportedFrozenAdapter(capturedAdapter: FrozenModelAdapter) {
  const adapter = resolveFrozenAdapter(capturedAdapter);
  if (!adapter || adapter.provider !== "openai" || !adapter.modelName || adapter.useResponsesApi !== true
    || !["none", "minimal", "low", "medium", "high", "xhigh", "max"].includes(adapter.reasoning?.effort)) {
    throw new ReleaseError("RELEASE_NOT_READY", 422, "This release's stored model adapter is unsupported.");
  }
  return adapter;
}

/** Direct-adapter settings for a release's captured model, with the same support checks as createFrozenModel. */
export function getFrozenModelSettings(capturedAdapter: FrozenModelAdapter): ModelSettings {
  const adapter = resolveSupportedFrozenAdapter(capturedAdapter);
  return {
    modelName: adapter.modelName,
    reasoningEffort: adapter.reasoning.effort,
    ...(adapter.maxTokens === undefined ? {} : { maxTokens: adapter.maxTokens }),
  };
}

export function createFrozenModel(capturedAdapter: FrozenModelAdapter) {
  const adapter = resolveSupportedFrozenAdapter(capturedAdapter);
  return new ChatOpenAI({
    modelName: adapter.modelName,
    useResponsesApi: adapter.useResponsesApi,
    reasoning: adapter.reasoning as ChatOpenAIFields["reasoning"],
    ...(adapter.maxTokens === undefined ? {} : { maxTokens: adapter.maxTokens }),
  });
}

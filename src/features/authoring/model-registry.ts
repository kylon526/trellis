import type { ReasoningEffort } from "./types";

export const MODEL_REGISTRY_VERIFIED_AT = "2026-11-03";
export const REASONING_EFFORTS: readonly ReasoningEffort[] = ["none", "low", "medium", "high", "xhigh", "max"];
export type SupportedModel = {
  id: string; label: string; provider: "openai"; api: "responses";
  reasoning: readonly ReasoningEffort[];
  maxOutputTokens: number; contextWindow: number;
  structuredOutputs: boolean; functionCalling: boolean; streaming: boolean;
  // Trellis omits temperature for these reasoning adapters.
  temperature: "omit";
  pricePerMillion: { input: number; cached: number; output: number };
  longContext: { threshold: number; inputMultiplier: number; outputMultiplier: number };
  documentation: string;
};

const capabilities = {
  provider: "openai", api: "responses", reasoning: REASONING_EFFORTS,
  maxOutputTokens: 128_000, contextWindow: 1_050_000,
  structuredOutputs: true, functionCalling: true, streaming: true,
  temperature: "omit", longContext: { threshold: 272_000, inputMultiplier: 2, outputMultiplier: 1.5 },
} as const;

export const SUPPORTED_MODELS: readonly SupportedModel[] = [
  { ...capabilities, id: "gpt-6-luna", label: "GPT-6 Luna", pricePerMillion: { input: 0.1, cached: 0.01, output: 0.5 }, documentation: "https://developers.openai.com/api/docs/models/gpt-6-luna" },
  { ...capabilities, id: "gpt-6.1-terra", label: "GPT-6.1 Terra", pricePerMillion: { input: 1, cached: 0.05, output: 5 }, documentation: "https://developers.openai.com/api/docs/models/gpt-6.1-terra" },
  { ...capabilities, id: "gpt-6.1-sol", label: "GPT-6.1 Sol", reasoning: REASONING_EFFORTS.filter(effort => effort !== "none"), pricePerMillion: { input: 2, cached: 0.1, output: 10 }, documentation: "https://developers.openai.com/api/docs/models/gpt-6.1-sol" },
];

export const DEFAULT_MODELS = { skill: "gpt-6-luna", agent: "gpt-6-luna", help: "gpt-6-luna" } as const;

// Saved drafts and published releases may still name retired models. They run
// on these replacements instead of failing as unsupported.
const RETIRED_MODEL_REPLACEMENTS: Readonly<Record<string, string>> = {
  "gpt-5.6-luna": "gpt-6-luna",
  "gpt-5.6-terra": "gpt-6.1-terra",
  "gpt-5.6-sol": "gpt-6.1-sol",
  "gpt-5.4": "gpt-6-luna",
};

export function resolveModelId(id: string): string {
  return Object.hasOwn(RETIRED_MODEL_REPLACEMENTS, id) ? RETIRED_MODEL_REPLACEMENTS[id] : id;
}

// Models without `none` (GPT-6.1 Sol) use their lowest supported effort when a
// default, fast mode, or a remapped configuration asks for `none`.
export function getCompatibleReasoningEffort(model: SupportedModel, effort: ReasoningEffort): ReasoningEffort {
  return effort === "none" && !model.reasoning.includes("none") ? model.reasoning[0] : effort;
}

export class ModelConfigError extends Error {
  readonly code = "INVALID_MODEL_CONFIG";
}

export function getSupportedModel(id: string): SupportedModel {
  const resolvedId = resolveModelId(id);
  const model = SUPPORTED_MODELS.find(model => model.id === resolvedId);
  if (!model) throw new ModelConfigError(`Unsupported model: ${id}. Choose a model from the supported registry.`);
  return model;
}

export function getRegisteredModelPricing(id: string, inputTokens = 0) {
  const model = SUPPORTED_MODELS.find(model => id === model.id || (id.startsWith(`${model.id}-`) && /^\d{4}-\d{2}-\d{2}$/.test(id.slice(model.id.length + 1))));
  if (!model) return null;
  const long = inputTokens > model.longContext.threshold;
  return {
    input: model.pricePerMillion.input * (long ? model.longContext.inputMultiplier : 1),
    cached: model.pricePerMillion.cached * (long ? model.longContext.inputMultiplier : 1),
    output: model.pricePerMillion.output * (long ? model.longContext.outputMultiplier : 1),
  };
}

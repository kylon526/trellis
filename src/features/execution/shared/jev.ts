import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import {
  recordCostEvent,
  type ExecutionLineage,
} from "@/src/infrastructure/persistence/execution-lineage";
import { getTypesafeApiKey } from "@/src/infrastructure/runtime/env";

export const JEV_MODEL = "jev-1.13.0";
export const JEV_ENDPOINT = "https://api.typesafe.ai/v1/systemone";
export const JEV_INPUT_PRICE_PER_MILLION = 0.042;
/** A Noul answer counts as true only when P(true) is strictly above this value. */
export const JEV_CONDITION_THRESHOLD = 0.5;

const REQUEST_BUDGET_MS = 10_000;
const MAX_RETRY_WAIT_MS = 2_000;
const DEFAULT_RETRY_WAIT_MS = 250;

const noulQuestionSchema = z.object({
  type: z.literal("noul"),
  instructions: z.string().min(1),
  criteria: z.object({ true: z.string(), false: z.string() }).optional(),
});

/** A true/false question. Jev answers with P(true). */
export type JevNoulQuestion = z.infer<typeof noulQuestionSchema>;

const probability = z.number().finite().min(0).max(1);
const responseSchema = z.object({
  model: z.literal(JEV_MODEL),
  answers: z.record(z.string(), z.object({ type: z.literal("noul"), noul: probability })),
  usage: z.object({
    input_tokens: z.number().int().nonnegative(),
    output_tokens: z.number().int().nonnegative(),
  }),
});

export type JevNoulResult = z.infer<typeof responseSchema>;

export class JevError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JevError";
  }
}

async function recordUsage(result: JevNoulResult, lineage: ExecutionLineage, operation: string) {
  const { input_tokens: inputTokens, output_tokens: outputTokens } = result.usage;
  const inputCost = inputTokens * JEV_INPUT_PRICE_PER_MILLION / 1_000_000;
  await recordCostEvent({
    sessionId: lineage.sessionId,
    scopeId: lineage.scopeId,
    costSourceType: "llm_usage",
    provider: "typesafe",
    vendorOperation: operation,
    model: result.model,
    promptTokens: inputTokens,
    completionTokens: outputTokens,
    totalTokens: inputTokens + outputTokens,
    amountUsd: inputCost,
    inputCostUsd: inputCost,
    inputPriceUsdPer1m: JEV_INPUT_PRICE_PER_MILLION,
    outputPriceUsdPer1m: 0,
    pricingVersion: `typesafe:${JEV_MODEL}:2026-09-21`,
    usageJson: result.usage,
    metadataJson: { costBasis: "published-rate-estimate" },
  }).catch((error: unknown) => {
    console.warn("Failed to record Jev usage event:", error);
  });
}

function retryWaitMs(response: Response) {
  const retryAfter = response.headers.get("retry-after");
  if (!retryAfter) return DEFAULT_RETRY_WAIT_MS;
  const seconds = Number(retryAfter);
  return Number.isFinite(seconds)
    ? Math.max(0, seconds * 1000)
    : Math.max(0, Date.parse(retryAfter) - Date.now());
}

/**
 * Asks TypeSafe Jev the given Noul questions about `state` in one request.
 * Every question must receive a valid answer. There is no fallback to another
 * model: any failure throws a JevError.
 */
export async function evaluateJevNoul(
  state: Record<string, unknown>,
  questions: Record<string, JevNoulQuestion>,
  options: { operation: string; lineage?: ExecutionLineage; signal?: AbortSignal }
): Promise<JevNoulResult> {
  const validatedQuestions = z.record(z.string(), noulQuestionSchema).parse(questions);
  if (Object.keys(validatedQuestions).length === 0) {
    throw new JevError("Jev requires at least one question.");
  }

  const body = JSON.stringify({ model: JEV_MODEL, state, questions: validatedQuestions });
  const headers = {
    Authorization: `Bearer ${getTypesafeApiKey()}`,
    "Content-Type": "application/json",
  };
  // The budget covers the whole exchange, including the single retry.
  const timeout = AbortSignal.timeout(REQUEST_BUDGET_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

  let response: Response | undefined;
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      response = await fetch(JEV_ENDPOINT, { method: "POST", headers, body, signal, cache: "no-store" });
      if (response.ok) break;
      const retryable = response.status === 429 || response.status >= 500;
      if (!retryable || attempt === 1) {
        // Provider error bodies may echo submitted state, so they are never logged.
        throw new JevError(`Jev ${options.operation} failed (HTTP ${response.status}).`);
      }
      const waitMs = retryWaitMs(response);
      await response.body?.cancel();
      if (!Number.isFinite(waitMs) || waitMs > MAX_RETRY_WAIT_MS) {
        throw new JevError(`Jev ${options.operation} is temporarily unavailable.`);
      }
      await delay(waitMs, undefined, { signal });
    }
  } catch (error) {
    if (error instanceof JevError) throw error;
    if (timeout.aborted) throw new JevError(`Jev ${options.operation} timed out.`);
    throw new JevError(`Jev ${options.operation} could not be reached.`);
  }

  const parsed = responseSchema.safeParse(await response!.json().catch(() => undefined));
  if (!parsed.success) {
    throw new JevError(`Jev ${options.operation} returned an invalid response.`);
  }
  const result = parsed.data;
  if (options.lineage) await recordUsage(result, options.lineage, options.operation);

  for (const id of Object.keys(validatedQuestions)) {
    if (!result.answers[id]) {
      throw new JevError(`Jev ${options.operation} returned no answer for ${id}.`);
    }
  }
  return result;
}

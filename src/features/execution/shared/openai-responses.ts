import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import {
  recordModelUsage,
  type ExecutionLineage,
} from "@/src/infrastructure/persistence/execution-lineage";

/** The model settings a structured call needs, resolved from a draft config or a frozen release adapter. */
export type ModelSettings = {
  modelName: string;
  reasoningEffort: string;
  maxTokens?: number;
};

export const MAX_MODEL_ATTEMPTS = 3;
// Matches the OpenAI SDK's default per-request timeout.
const REQUEST_TIMEOUT_MS = 10 * 60_000;
const MAX_RETRY_WAIT_MS = 20_000;
const BASE_RETRY_WAIT_MS = 500;

export class ModelCallError extends Error {
  constructor(message: string, readonly retryable: boolean) {
    super(message);
    this.name = "ModelCallError";
  }
}

type JsonSchema = Record<string, unknown>;

/**
 * OpenAI strict structured output accepts only closed objects whose properties
 * are all required. Free-form `object`/`any` fields produce open schemas, which
 * are sent non-strict and still validated locally.
 */
export function isStrictCompatibleSchema(schema: unknown, defs: Record<string, unknown> = {}, seen = new Set<unknown>()): boolean {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return false;
  if (seen.has(schema)) return true;
  seen.add(schema);
  const node = schema as JsonSchema;
  if (typeof node.$ref === "string") {
    const target = defs[node.$ref.replace(/^#\/\$defs\//, "")];
    return target !== undefined && isStrictCompatibleSchema(target, defs, seen);
  }
  if (Array.isArray(node.anyOf)) return node.anyOf.every(option => isStrictCompatibleSchema(option, defs, seen));
  if (node.type === undefined || "propertyNames" in node) return false;
  const types = Array.isArray(node.type) ? node.type : [node.type];
  if (types.includes("object")) {
    const properties = (node.properties ?? {}) as Record<string, unknown>;
    const required = Array.isArray(node.required) ? node.required : [];
    if (node.additionalProperties !== false) return false;
    if (Object.keys(properties).some(key => !required.includes(key))) return false;
    if (!Object.values(properties).every(property => isStrictCompatibleSchema(property, defs, seen))) return false;
  }
  if (types.includes("array") && !isStrictCompatibleSchema(node.items, defs, seen)) return false;
  return true;
}

export function toResponseFormat(schema: z.ZodType, name: string) {
  const jsonSchema = { ...(z.toJSONSchema(schema, { unrepresentable: "any", io: "output" }) as JsonSchema) };
  delete jsonSchema.$schema;
  const defs = (jsonSchema.$defs ?? {}) as Record<string, unknown>;
  return {
    type: "json_schema" as const,
    name,
    schema: jsonSchema,
    strict: isStrictCompatibleSchema(jsonSchema, defs),
  };
}

type ResponsesPayload = {
  status?: string;
  model?: string;
  output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string; refusal?: string }> }>;
  usage?: Record<string, unknown>;
  incomplete_details?: { reason?: string } | null;
  error?: { message?: string } | null;
};

function readOutput(payload: ResponsesPayload) {
  const parts = (payload.output ?? [])
    .filter(item => item.type === "message")
    .flatMap(item => item.content ?? []);
  const refusal = parts.find(part => part.type === "refusal")?.refusal;
  const text = parts.filter(part => part.type === "output_text").map(part => part.text ?? "").join("");
  return { refusal, text };
}

function retryWaitMs(attempt: number, response?: Response) {
  const retryAfter = response?.headers.get("retry-after");
  const seconds = retryAfter ? Number(retryAfter) : NaN;
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  return BASE_RETRY_WAIT_MS * 2 ** (attempt - 1);
}

const shortMessage = (value: unknown) =>
  typeof value === "string" && value.trim() ? `: ${value.trim().slice(0, 300).replace(/\.+$/, "")}` : "";

function getOpenAiConfig() {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new ModelCallError("Missing required environment variable OPENAI_API_KEY. Required for skill, agent, and help-model execution.", false);
  }
  const baseUrl = (process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/+$/, "");
  const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
  const organization = process.env.OPENAI_ORG_ID?.trim();
  const project = process.env.OPENAI_PROJECT_ID?.trim();
  if (organization) headers["OpenAI-Organization"] = organization;
  if (project) headers["OpenAI-Project"] = project;
  return { url: `${baseUrl}/responses`, headers };
}

async function attempt<T>(
  request: { url: string; headers: Record<string, string>; body: string },
  schema: z.ZodType<T>,
  options: { settings: ModelSettings; operation: string; lineage?: ExecutionLineage; signal?: AbortSignal; strict: boolean }
): Promise<{ output: T; model: string } | { retry: true; error: ModelCallError; response?: Response }> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  let response: Response;
  try {
    response = await fetch(request.url, { method: "POST", headers: request.headers, body: request.body, signal, cache: "no-store" });
  } catch {
    if (options.signal?.aborted) throw new ModelCallError(`${options.operation} was cancelled.`, false);
    const reason = timeout.aborted ? "timed out" : "could not reach the model provider";
    return { retry: true, error: new ModelCallError(`${options.operation} ${reason}.`, true) };
  }

  const payload = await response.json().catch(() => undefined) as ResponsesPayload | undefined;
  if (!response.ok) {
    const retryable = response.status === 408 || response.status === 409 || response.status === 429 || response.status >= 500;
    const error = new ModelCallError(
      `${options.operation} failed (HTTP ${response.status})${shortMessage(payload?.error?.message)}.`, retryable);
    if (!retryable) throw error;
    return { retry: true, error, response };
  }
  if (!payload) return { retry: true, error: new ModelCallError(`${options.operation} returned an unreadable response.`, true) };

  const model = typeof payload.model === "string" && payload.model ? payload.model : options.settings.modelName;
  // Billable usage is recorded even when the output is then rejected.
  if (options.lineage) {
    await recordModelUsage(options.lineage, {
      provider: "openai", operation: options.operation, model, usage: payload.usage,
      metadata: { status: payload.status ?? null, strictSchema: options.strict },
    });
  }

  if (payload.status === "incomplete") {
    const reason = payload.incomplete_details?.reason;
    throw new ModelCallError(reason === "max_output_tokens"
      ? `${options.operation} reached its output token limit before finishing.`
      : `${options.operation} returned an incomplete response${reason ? ` (${reason})` : ""}.`, false);
  }
  if (payload.status === "failed") {
    return { retry: true, error: new ModelCallError(`${options.operation} failed${shortMessage(payload.error?.message)}.`, true) };
  }
  const { refusal, text } = readOutput(payload);
  if (refusal) throw new ModelCallError(`${options.operation} was refused by the model: ${refusal.slice(0, 300)}`, false);

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { retry: true, error: new ModelCallError(`${options.operation} returned output that is not valid JSON.`, true) };
  }
  const validated = schema.safeParse(parsed);
  if (!validated.success) {
    const fields = validated.error.issues.slice(0, 5).map(issue => issue.path.join(".") || "output").join(", ");
    return { retry: true, error: new ModelCallError(`${options.operation} returned output that does not match its schema (${fields}).`, true) };
  }
  return { output: validated.data, model };
}

/**
 * Calls the OpenAI Responses API directly and returns output that matches
 * `schema`. Transient HTTP errors, unreadable responses, and output that fails
 * schema validation are retried, for at most MAX_MODEL_ATTEMPTS attempts in total.
 * Usage from every completed response is recorded on `lineage`.
 */
export async function generateStructuredOutput<T>(options: {
  settings: ModelSettings;
  prompt: string;
  schema: z.ZodType<T>;
  schemaName: string;
  operation: string;
  lineage?: ExecutionLineage;
  signal?: AbortSignal;
}): Promise<{ output: T; model: string }> {
  const { url, headers } = getOpenAiConfig();
  const format = toResponseFormat(options.schema, options.schemaName);
  const body = JSON.stringify({
    model: options.settings.modelName,
    input: options.prompt,
    reasoning: { effort: options.settings.reasoningEffort },
    ...(options.settings.maxTokens === undefined ? {} : { max_output_tokens: options.settings.maxTokens }),
    text: { format },
  });

  for (let attemptNumber = 1; ; attemptNumber += 1) {
    const result = await attempt({ url, headers, body }, options.schema, { ...options, strict: format.strict });
    if (!("retry" in result)) return result;
    const waitMs = retryWaitMs(attemptNumber, result.response);
    if (attemptNumber >= MAX_MODEL_ATTEMPTS || waitMs > MAX_RETRY_WAIT_MS) {
      const attempts = attemptNumber === 1 ? "1 attempt" : `${attemptNumber} attempts`;
      throw new ModelCallError(`${result.error.message} Gave up after ${attempts}.`, false);
    }
    await delay(waitMs, undefined, { signal: options.signal });
  }
}

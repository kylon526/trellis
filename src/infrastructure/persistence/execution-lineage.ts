import { SUPPORTED_MODELS, getRegisteredModelPricing, MODEL_REGISTRY_VERIFIED_AT } from "@/src/features/authoring";
import { randomUUID } from "crypto";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import type { LLMResult } from "@langchain/core/outputs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CostClient } from "token-costs";
import { createAdminClient } from "@/src/infrastructure/supabase/admin";

export type ExecutionActorType = "user" | "api_key" | "system";
export type ExecutionScopeType =
  | "agent_run"
  | "skill_run"
  | "tool_run"
  | "help_chat";
export type ExecutionStatus = "active" | "completed" | "interrupted" | "failed";

type ExecutionSessionRow = {
  id: string;
  actor_id: string;
  actor_type: ExecutionActorType;
  project_id: string;
  thread_id: string;
  request_id: string;
  root_action_type: string;
  root_action_label: string;
  status: ExecutionStatus;
};

type ExecutionScopeRow = {
  id: string;
  session_id: string;
  parent_scope_id: string | null;
  thread_id: string;
  scope_type: ExecutionScopeType;
  entity_type: string;
  entity_id: string;
  display_name: string;
  sequence_no: number;
};

type TokenCostsModelPricing = {
  input?: number;
  output?: number;
  cached?: number;
};

type TokenCostsPriceLookupResult = {
  pricing: TokenCostsModelPricing;
  date: string;
  stale: boolean;
};

export type ExecutionLineage = {
  sessionId: string;
  scopeId: string;
  parentScopeId: string | null;
  threadId: string;
  projectId: string;
  actorId: string;
  actorType: ExecutionActorType;
  requestId: string;
  rootActionType: string;
  rootActionLabel: string;
  scopeType: ExecutionScopeType;
  entityType: string;
  entityId: string;
  displayName: string;
  sequenceNo: number;
};

type GlobalLineageState = {
  adminClient: SupabaseClient | undefined;
};

const globalForLineage = globalThis as unknown as GlobalLineageState;

function getLineageClient() {
  if (!globalForLineage.adminClient) {
    globalForLineage.adminClient = createAdminClient();
  }

  return globalForLineage.adminClient;
}

function toLineageRef(
  session: ExecutionSessionRow,
  scope: ExecutionScopeRow,
  input: {
    actorId: string;
    actorType: ExecutionActorType;
    rootActionType: string;
    rootActionLabel: string;
    entityType: string;
    entityId: string;
    displayName: string;
  }
): ExecutionLineage {
  return {
    sessionId: session.id,
    scopeId: scope.id,
    parentScopeId: scope.parent_scope_id,
    threadId: scope.thread_id,
    projectId: session.project_id,
    actorId: input.actorId,
    actorType: input.actorType,
    requestId: session.request_id,
    rootActionType: input.rootActionType,
    rootActionLabel: input.rootActionLabel,
    scopeType: scope.scope_type,
    entityType: scope.entity_type,
    entityId: scope.entity_id,
    displayName: scope.display_name,
    sequenceNo: scope.sequence_no,
  };
}

export async function startExecutionLineage(input: {
  actorId: string;
  actorType: ExecutionActorType;
  projectId: string;
  threadId: string;
  rootActionType: string;
  rootActionLabel: string;
  scopeType: ExecutionScopeType;
  entityType: string;
  entityId: string;
  displayName: string;
  metadataJson?: Record<string, unknown>;
}) {
  const client = getLineageClient();
  const requestId = randomUUID();
  const sessionInsert = {
    actor_id: input.actorId,
    actor_type: input.actorType,
    project_id: input.projectId,
    thread_id: input.threadId,
    request_id: requestId,
    root_action_type: input.rootActionType,
    root_action_label: input.rootActionLabel,
    metadata_json: input.metadataJson ?? {},
  };

  const { data: session, error: sessionError } = await client
    .from("execution_sessions")
    .insert(sessionInsert)
    .select(
      "id, actor_id, actor_type, project_id, thread_id, request_id, root_action_type, root_action_label, status"
    )
    .single();

  if (sessionError || !session) {
    throw new Error(
      `Failed to create execution session: ${sessionError?.message || "unknown error"}`
    );
  }

  const scopeInsert = {
    session_id: session.id,
    parent_scope_id: null,
    scope_type: input.scopeType,
    entity_type: input.entityType,
    entity_id: input.entityId,
    display_name: input.displayName,
    sequence_no: 0,
    thread_id: input.threadId,
    request_id: requestId,
    metadata_json: input.metadataJson ?? {},
  };

  const { data: scope, error: scopeError } = await client
    .from("execution_scopes")
    .insert(scopeInsert)
    .select(
      "id, session_id, parent_scope_id, thread_id, scope_type, entity_type, entity_id, display_name, sequence_no"
    )
    .single();

  if (scopeError || !scope) {
    throw new Error(
      `Failed to create execution scope: ${scopeError?.message || "unknown error"}`
    );
  }

  return toLineageRef(session, scope, input);
}

export async function spawnExecutionScope(
  parent: ExecutionLineage,
  input: {
    scopeType: ExecutionScopeType;
    entityType: string;
    entityId: string;
    displayName: string;
    threadId?: string;
    metadataJson?: Record<string, unknown>;
  }
) {
  const client = getLineageClient();
  const parentScope = await getExecutionScopeById(parent.scopeId);
  const requestId = parent.requestId;
  const scopeInsert = {
    session_id: parent.sessionId,
    parent_scope_id: parent.scopeId,
    scope_type: input.scopeType,
    entity_type: input.entityType,
    entity_id: input.entityId,
    display_name: input.displayName,
    sequence_no: (parentScope?.sequence_no ?? parent.sequenceNo) + 1,
    thread_id: input.threadId || parent.threadId,
    request_id: requestId,
    metadata_json: input.metadataJson ?? {},
  };

  const { data: scope, error } = await client
    .from("execution_scopes")
    .insert(scopeInsert)
    .select(
      "id, session_id, parent_scope_id, thread_id, scope_type, entity_type, entity_id, display_name, sequence_no"
    )
    .single();

  if (error || !scope) {
    throw new Error(
      `Failed to create child execution scope: ${error?.message || "unknown error"}`
    );
  }

  return {
    ...parent,
    scopeId: scope.id,
    parentScopeId: scope.parent_scope_id,
    threadId: scope.thread_id,
    scopeType: scope.scope_type,
    entityType: scope.entity_type,
    entityId: scope.entity_id,
    displayName: scope.display_name,
    sequenceNo: scope.sequence_no,
  };
}

export async function getExecutionSessionById(sessionId: string) {
  const client = getLineageClient();
  const { data, error } = await client
    .from("execution_sessions")
    .select(
      "id, actor_id, actor_type, project_id, thread_id, request_id, root_action_type, root_action_label, status"
    )
    .eq("id", sessionId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load execution session: ${error.message}`);
  }

  return data as ExecutionSessionRow | null;
}

export async function getExecutionScopeById(scopeId: string) {
  const client = getLineageClient();
  const { data, error } = await client
    .from("execution_scopes")
    .select(
      "id, session_id, parent_scope_id, thread_id, scope_type, entity_type, entity_id, display_name, sequence_no"
    )
    .eq("id", scopeId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load execution scope: ${error.message}`);
  }

  return data as ExecutionScopeRow | null;
}

export async function findExecutionScopeByThreadAndEntity(input: {
  threadId: string;
  scopeType: ExecutionScopeType;
  entityType: string;
  entityId: string;
}) {
  const client = getLineageClient();
  const { data, error } = await client
    .from("execution_scopes")
    .select(
      "id, session_id, parent_scope_id, thread_id, scope_type, entity_type, entity_id, display_name, sequence_no"
    )
    .eq("thread_id", input.threadId)
    .eq("scope_type", input.scopeType)
    .eq("entity_type", input.entityType)
    .eq("entity_id", input.entityId)
    .order("created_at", { ascending: false })
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to lookup execution scope: ${error.message}`);
  }

  return data as ExecutionScopeRow | null;
}

export async function completeExecutionSession(
  sessionId: string,
  status: Exclude<ExecutionStatus, "active">,
  completedAt = new Date().toISOString()
) {
  const client = getLineageClient();
  const { error } = await client
    .from("execution_sessions")
    .update({ status, completed_at: completedAt })
    .eq("id", sessionId);

  if (error) {
    throw new Error(`Failed to complete execution session: ${error.message}`);
  }
}

export async function completeExecutionScope(
  scopeId: string,
  status: Exclude<ExecutionStatus, "active">,
  completedAt = new Date().toISOString()
) {
  const client = getLineageClient();
  const { error } = await client
    .from("execution_scopes")
    .update({ status, completed_at: completedAt })
    .eq("id", scopeId);

  if (error) {
    throw new Error(`Failed to complete execution scope: ${error.message}`);
  }
}

export async function recordCostEvent(input: {
  sessionId: string;
  scopeId: string;
  costSourceType: string;
  provider?: string | null;
  vendorOperation?: string | null;
  model?: string | null;
  currency?: string;
  amountUsd?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  cachedPromptTokens?: number;
  reasoningTokens?: number;
  inputCostUsd?: number;
  outputCostUsd?: number;
  inputPriceUsdPer1m?: number | null;
  cachedInputPriceUsdPer1m?: number | null;
  outputPriceUsdPer1m?: number | null;
  pricingVersion?: string | null;
  usageJson?: Record<string, unknown>;
  metadataJson?: Record<string, unknown>;
}) {
  const client = getLineageClient();
  const { error } = await client.from("cost_events").insert({
    session_id: input.sessionId,
    scope_id: input.scopeId,
    cost_source_type: input.costSourceType,
    provider: input.provider ?? null,
    vendor_operation: input.vendorOperation ?? null,
    model: input.model ?? null,
    currency: input.currency ?? "USD",
    amount_usd: input.amountUsd ?? 0,
    prompt_tokens: input.promptTokens ?? 0,
    completion_tokens: input.completionTokens ?? 0,
    total_tokens: input.totalTokens ?? 0,
    cached_prompt_tokens: input.cachedPromptTokens ?? 0,
    reasoning_tokens: input.reasoningTokens ?? 0,
    input_cost_usd: input.inputCostUsd ?? 0,
    output_cost_usd: input.outputCostUsd ?? 0,
    input_price_usd_per_1m: input.inputPriceUsdPer1m ?? null,
    cached_input_price_usd_per_1m: input.cachedInputPriceUsdPer1m ?? null,
    output_price_usd_per_1m: input.outputPriceUsdPer1m ?? null,
    pricing_version: input.pricingVersion ?? null,
    usage_json: input.usageJson ?? {},
    metadata_json: input.metadataJson ?? {},
  });

  if (error) {
    throw new Error(`Failed to record cost event: ${error.message}`);
  }
}

type ExecutionUsageMetadata = {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
  inputTokenCount?: number;
  outputTokenCount?: number;
  totalTokenCount?: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  cached_input_tokens?: number;
  cached_output_tokens?: number;
  cached_prompt_tokens?: number;
  reasoning_tokens?: number;
  cache_read_tokens?: number;
  cache_write_tokens?: number;
  cached_tokens?: number;
  reasoning?: number;
  input_token_details?: {
    cache_read?: number;
    cache_creation?: number;
    cached_tokens?: number;
  };
  input_tokens_details?: {
    cached_tokens?: number;
  };
  output_token_details?: {
    reasoning?: number;
    reasoning_tokens?: number;
  };
  output_tokens_details?: {
    reasoning_tokens?: number;
  };
  completion_tokens_details?: {
    reasoning_tokens?: number;
  };
};

const TOKEN_COSTS_PROVIDER = "openai";
const TOKEN_COSTS_PRICING_VERSION = "token-costs";

const TOKEN_COSTS_CUSTOM_MODELS: Record<string, TokenCostsModelPricing> = Object.fromEntries(
  SUPPORTED_MODELS.map(model => [model.id, model.pricePerMillion])
);

type TokenCostsClientState = {
  client:
    | Promise<{
        getModelPricingOrNull: (
          provider: string,
          modelId: string
        ) => Promise<TokenCostsPriceLookupResult | null>;
      }>
    | undefined;
};

const globalForTokenCosts = globalThis as unknown as TokenCostsClientState;

async function getTokenCostsClient() {
  if (!globalForTokenCosts.client) {
    globalForTokenCosts.client = (async () => {
      return new CostClient({
        offline: true,
        customProviders: {
          openai: TOKEN_COSTS_CUSTOM_MODELS,
        },
        suppressDeprecationWarnings: true,
      });
    })();
  }

  return globalForTokenCosts.client;
}

function toPositiveNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function getCachedPromptTokens(usage: ExecutionUsageMetadata | undefined) {
  return (
    toPositiveNumber(usage?.cached_input_tokens) ||
    toPositiveNumber(usage?.cache_read_tokens) ||
    toPositiveNumber(usage?.cached_prompt_tokens) ||
    toPositiveNumber(usage?.cached_tokens) ||
    toPositiveNumber(usage?.input_token_details?.cache_read) ||
    toPositiveNumber(usage?.input_token_details?.cached_tokens) ||
    toPositiveNumber(usage?.input_tokens_details?.cached_tokens) ||
    0
  );
}

function getReasoningTokens(usage: ExecutionUsageMetadata | undefined) {
  return (
    toPositiveNumber(usage?.reasoning_tokens) ||
    toPositiveNumber(usage?.reasoning) ||
    toPositiveNumber(usage?.output_token_details?.reasoning) ||
    toPositiveNumber(usage?.output_token_details?.reasoning_tokens) ||
    toPositiveNumber(usage?.output_tokens_details?.reasoning_tokens) ||
    toPositiveNumber(usage?.completion_tokens_details?.reasoning_tokens) ||
    0
  );
}

async function getPricingForModel(model: string | null) {
  if (!model) return null;

  const client = await getTokenCostsClient();
  const modelCandidates = [model, model.replace(/-\d{4}-\d{2}-\d{2}$/, "")];

  for (const candidate of modelCandidates) {
    const trimmed = candidate.trim();
    if (!trimmed) continue;
    const pricing = await client.getModelPricingOrNull(
      TOKEN_COSTS_PROVIDER,
      trimmed
    );
    if (pricing) return pricing;
  }

  return null;
}

function estimateUsdForUsage(
  pricing: TokenCostsModelPricing | null,
  usage: ExecutionUsageMetadata | undefined
) {
  if (!pricing) {
    return {
      amountUsd: 0,
      inputCostUsd: 0,
      outputCostUsd: 0,
      inputPriceUsdPer1m: null,
      cachedInputPriceUsdPer1m: null,
      outputPriceUsdPer1m: null,
      pricingVersion: null,
    };
  }

  const promptTokens =
    toPositiveNumber(usage?.input_tokens) ||
    toPositiveNumber(usage?.promptTokens);
  const completionTokens =
    toPositiveNumber(usage?.output_tokens) ||
    toPositiveNumber(usage?.completionTokens);
  const cachedPromptTokens = Math.min(
    getCachedPromptTokens(usage),
    promptTokens
  );
  const billedPromptTokens = Math.max(promptTokens - cachedPromptTokens, 0);
  const inputCostUsd =
    (billedPromptTokens * (pricing.input ?? 0) +
      cachedPromptTokens * (pricing.cached ?? pricing.input ?? 0)) /
    1_000_000;
  const outputCostUsd = (completionTokens * (pricing.output ?? 0)) / 1_000_000;

  return {
    amountUsd: inputCostUsd + outputCostUsd,
    inputCostUsd,
    outputCostUsd,
    inputPriceUsdPer1m: pricing.input ?? null,
    cachedInputPriceUsdPer1m: pricing.cached ?? pricing.input ?? null,
    outputPriceUsdPer1m: pricing.output ?? null,
    pricingVersion: TOKEN_COSTS_PRICING_VERSION,
  };
}

/** Token counts and estimated cost for one model call's reported usage. */
async function summarizeUsage(usage: ExecutionUsageMetadata | undefined, model: string | null) {
  const promptTokens =
    toPositiveNumber(usage?.input_tokens) ||
    toPositiveNumber(usage?.promptTokens) ||
    toPositiveNumber(usage?.inputTokenCount);
  const completionTokens =
    toPositiveNumber(usage?.output_tokens) ||
    toPositiveNumber(usage?.completionTokens) ||
    toPositiveNumber(usage?.outputTokenCount);
  const totalTokens =
    toPositiveNumber(usage?.total_tokens) ||
    toPositiveNumber(usage?.totalTokens) ||
    toPositiveNumber(usage?.totalTokenCount) ||
    promptTokens + completionTokens;
  const cachedPromptTokens = getCachedPromptTokens(usage);
  const pricingResult = await getPricingForModel(model);
  const {
    amountUsd,
    inputCostUsd,
    outputCostUsd,
    inputPriceUsdPer1m,
    cachedInputPriceUsdPer1m,
    outputPriceUsdPer1m,
  } = estimateUsdForUsage(getRegisteredModelPricing(model || "", promptTokens) ?? pricingResult?.pricing ?? null, usage);
  const reasoningTokens = getReasoningTokens(usage);
  const pricingVersion = getRegisteredModelPricing(model || "") ? `trellis-registry:${MODEL_REGISTRY_VERIFIED_AT}` : pricingResult
    ? `token-costs:${pricingResult.date}${pricingResult.stale ? ":stale" : ""}`
    : null;

  return {
    promptTokens,
    completionTokens,
    totalTokens,
    cachedPromptTokens,
    reasoningTokens,
    amountUsd,
    inputCostUsd,
    outputCostUsd,
    inputPriceUsdPer1m,
    cachedInputPriceUsdPer1m,
    outputPriceUsdPer1m,
    pricingVersion,
  };
}

async function extractUsageMetadata(
  output: LLMResult,
  fallbackModelName: string | null = null
) {
  const firstGeneration = output.generations?.[0]?.[0] as
    | {
        message?: {
          usage_metadata?: ExecutionUsageMetadata;
          response_metadata?: Record<string, unknown>;
        };
        generationInfo?: Record<string, unknown>;
      }
    | undefined;

  const usage =
    firstGeneration?.message?.usage_metadata ??
    (output.llmOutput?.estimatedTokenUsage as
      | ExecutionUsageMetadata
      | undefined) ??
    (output.llmOutput?.tokenUsage as ExecutionUsageMetadata | undefined) ??
    undefined;
  const model =
    (firstGeneration?.message?.response_metadata?.model_name as
      | string
      | undefined) ??
    (firstGeneration?.generationInfo?.model_name as string | undefined) ??
    fallbackModelName ??
    null;

  return {
    ...(await summarizeUsage(usage, model)),
    usageJson: {
      messageUsageMetadata: firstGeneration?.message?.usage_metadata ?? null,
      llmOutputEstimatedTokenUsage:
        output.llmOutput?.estimatedTokenUsage ?? null,
      llmOutputTokenUsage: output.llmOutput?.tokenUsage ?? null,
      generationInfo: firstGeneration?.generationInfo ?? null,
    },
    model,
  };
}

/**
 * Records one model call's reported usage as a cost event on the lineage scope.
 * Used by direct provider adapters; failures are logged and never fail the run.
 */
export async function recordModelUsage(
  lineage: ExecutionLineage,
  input: {
    provider: string;
    operation: string;
    model: string;
    usage: Record<string, unknown> | undefined;
    metadata?: Record<string, unknown>;
  }
) {
  try {
    const summary = await summarizeUsage(input.usage as ExecutionUsageMetadata | undefined, input.model);
    if (!summary.promptTokens && !summary.completionTokens && !summary.totalTokens) return;
    await recordCostEvent({
      sessionId: lineage.sessionId,
      scopeId: lineage.scopeId,
      costSourceType: "llm_usage",
      provider: input.provider,
      vendorOperation: input.operation,
      model: input.model,
      ...summary,
      usageJson: input.usage ?? {},
      metadataJson: input.metadata ?? {},
    });
  } catch (error) {
    console.warn("Failed to record model usage event:", error);
  }
}

export function createExecutionLineageCallbacksWithModel(
  lineage: ExecutionLineage,
  fallbackModelName: string | null
) {
  return [
    BaseCallbackHandler.fromMethods({
      handleLLMEnd: async (output, runId, parentRunId, tags, extraParams) => {
        try {
          const {
            promptTokens,
            completionTokens,
            totalTokens,
            cachedPromptTokens,
            reasoningTokens,
            amountUsd,
            inputCostUsd,
            outputCostUsd,
            inputPriceUsdPer1m,
            cachedInputPriceUsdPer1m,
            outputPriceUsdPer1m,
            pricingVersion,
            usageJson,
            model,
          } = await extractUsageMetadata(output, fallbackModelName);

          if (
            !promptTokens &&
            !completionTokens &&
            !totalTokens &&
            !cachedPromptTokens &&
            !reasoningTokens
          ) {
            return;
          }

          await recordCostEvent({
            sessionId: lineage.sessionId,
            scopeId: lineage.scopeId,
            costSourceType: "llm_usage",
            provider:
              typeof extraParams?.ls_provider === "string"
                ? extraParams.ls_provider
                : null,
            vendorOperation:
              typeof extraParams?.ls_model_type === "string"
                ? extraParams.ls_model_type
                : null,
            model,
            amountUsd,
            promptTokens,
            completionTokens,
            totalTokens,
            cachedPromptTokens,
            reasoningTokens,
            inputCostUsd,
            outputCostUsd,
            inputPriceUsdPer1m,
            cachedInputPriceUsdPer1m,
            outputPriceUsdPer1m,
            pricingVersion,
            usageJson,
            metadataJson: {
              runId,
              parentRunId: parentRunId ?? null,
              tags: tags ?? [],
              extraParams: extraParams ?? {},
            },
          });
        } catch (error) {
          console.warn("Failed to record LLM usage event:", error);
        }
      },
    }),
  ];
}

export async function finalizeExecutionLineage(
  lineage: ExecutionLineage,
  status: Exclude<ExecutionStatus, "active">
) {
  await Promise.all([
    completeExecutionScope(lineage.scopeId, status),
    completeExecutionSession(lineage.sessionId, status),
  ]);
}

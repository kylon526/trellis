import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { execSync } from "node:child_process";

const { loadEnvConfig } = nextEnv;

loadEnvConfig(process.cwd());

const LOCAL_SUPABASE_HOSTS = new Set(["127.0.0.1", "localhost"]);

function readEnv(name) {
  return process.env[name]?.trim() || "";
}

function isLocalSupabaseUrl(value) {
  try {
    const url = new URL(value);
    return LOCAL_SUPABASE_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

function parseEnvOutput(output) {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .reduce((env, line) => {
      const separatorIndex = line.indexOf("=");
      if (separatorIndex <= 0) return env;

      const key = line.slice(0, separatorIndex).trim();
      let value = line.slice(separatorIndex + 1).trim();

      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }

      env[key] = value;
      return env;
    }, {});
}

function resolveSupabaseConfig() {
  const envSupabaseUrl = readEnv("NEXT_PUBLIC_SUPABASE_URL");
  const envServiceRoleKey = readEnv("SUPABASE_SERVICE_ROLE_KEY");

  if (envSupabaseUrl && envServiceRoleKey && isLocalSupabaseUrl(envSupabaseUrl)) {
    return {
      supabaseUrl: envSupabaseUrl,
      serviceRoleKey: envServiceRoleKey,
      source: "environment",
    };
  }

  try {
    const output = execSync(
      "SUPABASE_TELEMETRY_DISABLED=1 npx supabase@2.120.0 status -o env",
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }
    );
    const statusEnv = parseEnvOutput(output);
    const statusSupabaseUrl = statusEnv.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
    const statusServiceRoleKey =
      statusEnv.SUPABASE_SERVICE_ROLE_KEY?.trim() || "";

    if (
      statusSupabaseUrl &&
      statusServiceRoleKey &&
      isLocalSupabaseUrl(statusSupabaseUrl)
    ) {
      return {
        supabaseUrl: statusSupabaseUrl,
        serviceRoleKey: statusServiceRoleKey,
        source: "supabase-status",
      };
    }
  } catch {
    return null;
  }

  return null;
}

const config = resolveSupabaseConfig();

if (!config) {
  console.log(
    "Skipping execution-lineage verification because no local Supabase configuration was found."
  );
  process.exit(0);
}

const supabase = createClient(config.supabaseUrl, config.serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const organizationId = randomUUID();
const projectId = randomUUID();
let ownerUserId = null;
const requestId = randomUUID();
const sessionId = randomUUID();
const rootScopeId = randomUUID();
const childScopeId = randomUUID();

const sessionRow = {
  id: sessionId,
  actor_id: "smoke-user",
  actor_type: "user",
  project_id: projectId,
  thread_id: `smoke-thread-${requestId}`,
  request_id: requestId,
  root_action_type: "smoke",
  root_action_label: "Execution lineage smoke test",
  metadata_json: { source: "verify-execution-lineage" },
};

const rootScopeRow = {
  id: rootScopeId,
  session_id: sessionId,
  parent_scope_id: null,
  scope_type: "agent_run",
  entity_type: "agent",
  entity_id: "smoke-agent-root",
  display_name: "Smoke Agent",
  sequence_no: 0,
  thread_id: sessionRow.thread_id,
  request_id: requestId,
  metadata_json: {},
};

const childScopeRow = {
  id: childScopeId,
  session_id: sessionId,
  parent_scope_id: rootScopeId,
  scope_type: "tool_run",
  entity_type: "tool",
  entity_id: "smoke-tool",
  display_name: "Smoke Tool",
  sequence_no: 1,
  thread_id: sessionRow.thread_id,
  request_id: requestId,
  metadata_json: {},
};

try {
  const { data: owner, error: ownerError } = await supabase.auth.admin.createUser({
    email: `lineage-${requestId}@trellis.test`, email_confirm: true,
  });
  if (ownerError || !owner.user) throw ownerError || new Error("Missing lineage fixture owner");
  ownerUserId = owner.user.id;
  sessionRow.actor_id = ownerUserId;
  for (const [table, row] of [
    ["organizations", { id: organizationId, owner_user_id: ownerUserId, name: `Lineage ${requestId}` }],
    ["projects", { id: projectId, organization_id: organizationId, name: "Lineage project" }],
  ]) {
    const { error } = await supabase.from(table).insert(row);
    if (error) throw error;
  }
  const { error: sessionError } = await supabase
    .from("execution_sessions")
    .insert(sessionRow);
  if (sessionError) throw sessionError;

  const { error: rootScopeError } = await supabase
    .from("execution_scopes")
    .insert(rootScopeRow);
  if (rootScopeError) throw rootScopeError;

  const { error: childScopeError } = await supabase
    .from("execution_scopes")
    .insert(childScopeRow);
  if (childScopeError) throw childScopeError;

  const rootEvent = {
    session_id: sessionId,
    scope_id: rootScopeId,
    cost_source_type: "llm_usage",
    provider: "openai",
    vendor_operation: "smoke-root",
    model: "smoke-model",
    amount_usd: 0.0125,
    prompt_tokens: 100,
    completion_tokens: 50,
    total_tokens: 150,
    cached_prompt_tokens: 20,
    reasoning_tokens: 12,
    input_cost_usd: 0.01,
    output_cost_usd: 0.0025,
    pricing_version: "smoke",
    usage_json: { source: "root" },
    metadata_json: { source: "verify-execution-lineage" },
  };

  const childEvent = {
    session_id: sessionId,
    scope_id: childScopeId,
    cost_source_type: "tool_call",
    provider: "mcp",
    vendor_operation: "smoke-child",
    model: "smoke-model",
    amount_usd: 0.004,
    prompt_tokens: 0,
    completion_tokens: 0,
    total_tokens: 40,
    cached_prompt_tokens: 5,
    reasoning_tokens: 3,
    input_cost_usd: 0,
    output_cost_usd: 0.004,
    pricing_version: "smoke",
    usage_json: { source: "child" },
    metadata_json: { source: "verify-execution-lineage" },
  };

  const { error: rootEventError } = await supabase
    .from("cost_events")
    .insert(rootEvent);
  if (rootEventError) throw rootEventError;

  const { error: childEventError } = await supabase
    .from("cost_events")
    .insert(childEvent);
  if (childEventError) throw childEventError;

  const { data: sessionSummary, error: sessionSummaryError } = await supabase.rpc(
    "execution_session_cost_summary",
    {
      p_session_id: sessionId,
    }
  );
  if (sessionSummaryError) throw sessionSummaryError;

  const { data: scopeSummary, error: scopeSummaryError } = await supabase.rpc(
    "execution_scope_cost_summary",
    {
      p_scope_id: rootScopeId,
    }
  );
  if (scopeSummaryError) throw scopeSummaryError;

  const sessionCostRow = Array.isArray(sessionSummary) ? sessionSummary[0] : sessionSummary;
  const scopeCostRow = Array.isArray(scopeSummary) ? scopeSummary[0] : scopeSummary;

  if (!sessionCostRow || !scopeCostRow) {
    throw new Error("Missing summary rows.");
  }

  const sessionTokens = Number(sessionCostRow.total_tokens || 0);
  const sessionCachedTokens = Number(sessionCostRow.cached_prompt_tokens || 0);
  const sessionReasoningTokens = Number(sessionCostRow.reasoning_tokens || 0);
  const scopeTokens = Number(scopeCostRow.rolled_up_total_tokens || 0);
  const scopeCachedTokens = Number(scopeCostRow.rolled_up_cached_prompt_tokens || 0);
  const scopeReasoningTokens = Number(scopeCostRow.rolled_up_reasoning_tokens || 0);

  if (
    sessionTokens !== 190 ||
    sessionCachedTokens !== 25 ||
    sessionReasoningTokens !== 15 ||
    scopeTokens !== 190 ||
    scopeCachedTokens !== 25 ||
    scopeReasoningTokens !== 15
  ) {
    throw new Error(
      `Unexpected summary totals. session=${sessionTokens}/${sessionCachedTokens}/${sessionReasoningTokens}, scope=${scopeTokens}/${scopeCachedTokens}/${scopeReasoningTokens}`
    );
  }

  const { error: cleanupError } = await supabase
    .from("execution_sessions")
    .delete()
    .eq("id", sessionId);
  if (cleanupError) throw cleanupError;

  console.log(
    `Execution lineage smoke test passed via ${config.source}: session=${sessionId}`
  );
} catch (error) {
  try {
    await supabase.from("execution_sessions").delete().eq("id", sessionId);
  } catch {}

  console.error("Execution lineage smoke test failed:", error);
  process.exitCode = 1;
} finally {
  // Project deletion cascades through sessions, scopes and cost events.
  for (const [table, id] of [["projects", projectId], ["organizations", organizationId]]) {
    const { error } = await supabase.from(table).delete().eq("id", id);
    if (error) { console.error(`Failed to clean lineage fixture ${table}:`, error.message); process.exitCode = 1; }
  }
  if (ownerUserId) {
    const { error } = await supabase.auth.admin.deleteUser(ownerUserId);
    if (error) { console.error("Failed to clean lineage owner:", error.message); process.exitCode = 1; }
  }
}

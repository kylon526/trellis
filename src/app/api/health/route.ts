import { NextResponse } from "next/server";
import { createAdminClient } from "@/src/infrastructure/supabase/admin";
import { checkDatabaseConnection } from "@/src/infrastructure/persistence/checkpointer";
import {
  validateHostedRuntimeEnv,
  type RuntimeEnvCheck,
} from "@/src/infrastructure/runtime/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type DependencyCheck = {
  status: "ready" | "failed" | "skipped";
  detail: string;
  latencyMs?: number;
};

type ReadinessPayload = {
  ok: boolean;
  status: "ready" | "not_ready";
  timestamp: string;
  checks: {
    env: {
      status: "ready" | "failed";
      detail: string;
      variables: RuntimeEnvCheck[];
    };
    database: DependencyCheck;
    supabase: DependencyCheck;
  };
};

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

async function checkSupabaseConnection() {
  const startedAt = Date.now();
  const supabase = createAdminClient();
  const { error } = await supabase.from("organizations").select("id").limit(1);

  if (error) {
    throw new Error(error.message);
  }

  return { latencyMs: Date.now() - startedAt };
}

function buildSkippedCheck(detail: string): DependencyCheck {
  return { status: "skipped", detail };
}

function logDependencyFailure(component: string, error: unknown) {
  console.error(`[health] ${component} readiness check failed.`, error);
}

function resolveDependencyCheck(
  component: "database" | "supabase",
  result: PromiseSettledResult<{ latencyMs: number }>,
  successDetail: string,
  failureDetail: string
): DependencyCheck {
  if (result.status === "fulfilled") {
    return {
      status: "ready",
      detail: successDetail,
      latencyMs: result.value.latencyMs,
    };
  }

  logDependencyFailure(component, result.reason);
  return {
    status: "failed",
    detail: failureDetail,
  };
}

async function getReadinessPayload(): Promise<ReadinessPayload> {
  const envValidation = validateHostedRuntimeEnv();
  const dependencyChecks = {
    database: buildSkippedCheck(
      "Skipped because required runtime environment variables are not fully configured."
    ),
    supabase: buildSkippedCheck(
      "Skipped because required runtime environment variables are not fully configured."
    ),
  };

  if (envValidation.ok) {
    const [databaseResult, supabaseResult] = await Promise.allSettled([
      checkDatabaseConnection(),
      checkSupabaseConnection(),
    ]);

    dependencyChecks.database = resolveDependencyCheck(
      "database",
      databaseResult,
      "Checkpoint database is reachable.",
      "Checkpoint database readiness check failed."
    );

    dependencyChecks.supabase = resolveDependencyCheck(
      "supabase",
      supabaseResult,
      "Supabase data API is reachable.",
      "Supabase readiness check failed."
    );
  }

  const ok =
    envValidation.ok &&
    dependencyChecks.database.status === "ready" &&
    dependencyChecks.supabase.status === "ready";

  return {
    ok,
    status: ok ? "ready" : "not_ready",
    timestamp: new Date().toISOString(),
    checks: {
      env: {
        status: envValidation.ok ? "ready" : "failed",
        detail: envValidation.ok
          ? "Required hosted runtime environment variables are configured."
          : "One or more required hosted runtime environment variables are missing or invalid.",
        variables: envValidation.checks,
      },
      database: dependencyChecks.database,
      supabase: dependencyChecks.supabase,
    },
  };
}

export async function GET() {
  const readiness = await getReadinessPayload();

  return NextResponse.json(readiness, {
    status: readiness.ok ? 200 : 503,
    headers: NO_STORE_HEADERS,
  });
}

export async function HEAD() {
  const readiness = await getReadinessPayload();

  return new Response(null, {
    status: readiness.ok ? 200 : 503,
    headers: NO_STORE_HEADERS,
  });
}

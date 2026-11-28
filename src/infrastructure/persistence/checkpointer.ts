import { Pool } from "pg";
import { PostgresSaver } from "@langchain/langgraph-checkpoint-postgres";
import { getCheckpointDatabaseUrl } from "@/src/infrastructure/runtime/env";
import { safeLogActivity } from "@/src/infrastructure/activity-log";
import { createAdminClient } from "@/src/infrastructure/supabase/admin";

type GlobalPersistenceState = {
  pool: Pool | undefined;
  checkpointer: PostgresSaver | undefined;
  isDbSetup: boolean | undefined;
};

// Reuse the same pool and saver across HMR reloads in development.
const globalForDb = globalThis as unknown as GlobalPersistenceState;

/** The server-only runtime database pool shared by Agent checkpoints and paused Skill runs. */
export function getRuntimeDatabasePool() {
  if (!globalForDb.pool) {
    globalForDb.pool = new Pool({
      connectionString: getCheckpointDatabaseUrl(),
      max: 10,
    });
  }

  return globalForDb.pool;
}

export function getCheckpointer() {
  if (!globalForDb.checkpointer) {
    globalForDb.checkpointer = new PostgresSaver(getRuntimeDatabasePool());
  }

  return globalForDb.checkpointer;
}

export async function ensureDbSetup() {
  if (!globalForDb.isDbSetup) {
    await getCheckpointer().setup();
    globalForDb.isDbSetup = true;
  }
}

export async function checkDatabaseConnection() {
  const startedAt = Date.now();
  try {
    await getRuntimeDatabasePool().query("select 1");
  } catch (error) {
    await safeLogActivity(createAdminClient(), {
      actorType: "system",
      action: "checkpoint.connection_failed",
      status: "failed",
      error: { message: error instanceof Error ? error.message : "Unknown error" },
    });
    throw error;
  }
  return { latencyMs: Date.now() - startedAt };
}

import { readdirSync, rmSync } from "node:fs";
import { deleteOrganizationHierarchy } from "@/src/features/platform/server/delete-hierarchy";
import { createAdminClient } from "@/src/infrastructure/supabase/admin";
import {
  cleanupPlaywrightAuthUsersForRun,
} from "./authUsers";
import {
  buildPlaywrightManagedFixtureNamePrefix,
} from "./testData";
import {
  playwrightAuthStateDirectory,
  playwrightRunSlug,
  resolvePlaywrightAuthStateDirectory,
} from "./env";
import {
  listRecordedPlaywrightRuns,
  listStalePlaywrightRuns,
  removeCurrentPlaywrightRunRecord,
  removeRecordedPlaywrightRun,
} from "./runRegistry";

type OrganizationRecord = {
  id: string;
  name: string;
};

async function cleanupPlaywrightFixtureHierarchiesForPrefix(
  namePrefix: string
): Promise<void> {
  const supabase = createAdminClient();
  const { data, error } = await supabase
    .from("organizations")
    .select("id, name")
    .ilike("name", `${namePrefix}%`)
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(
      `Failed to list Playwright fixture organizations for cleanup: ${error.message}`
    );
  }

  for (const organization of (data || []) as OrganizationRecord[]) {
    await deleteOrganizationHierarchy(organization.id, supabase);
  }
}

async function cleanupPlaywrightFixtureHierarchiesForRun(
  runSlug: string
): Promise<void> {
  await cleanupPlaywrightFixtureHierarchiesForPrefix(
    buildPlaywrightManagedFixtureNamePrefix(runSlug)
  );
}

function cleanupPlaywrightAuthStateCacheForRun(runSlug: string): void {
  rmSync(resolvePlaywrightAuthStateDirectory(runSlug), {
    force: true,
    recursive: true,
  });
}

function cleanupOrphanedPlaywrightAuthStateCaches(): void {
  const trackedRunSlugs = new Set(
    listRecordedPlaywrightRuns().map((snapshot) => snapshot.runSlug)
  );
  trackedRunSlugs.add(playwrightRunSlug);

  try {
    const entries = readdirSync(playwrightAuthStateDirectory, {
      withFileTypes: true,
    });

    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue;
      }

      if (trackedRunSlugs.has(entry.name)) {
        continue;
      }

      cleanupPlaywrightAuthStateCacheForRun(entry.name);
    }
  } catch {}
}

function collectFailure(
  failures: string[],
  target: string,
  error: unknown
): void {
  const message = error instanceof Error ? error.message : String(error);
  failures.push(`${target}: ${message}`);
}

async function cleanupPlaywrightHarnessStateForRun(
  runSlug: string
): Promise<void> {
  const failures: string[] = [];

  await cleanupPlaywrightFixtureHierarchiesForRun(runSlug).catch((error) => {
    collectFailure(failures, `${runSlug}:fixture-hierarchies`, error);
  });
  await cleanupPlaywrightAuthUsersForRun(runSlug).catch((error) => {
    collectFailure(failures, `${runSlug}:auth-users`, error);
  });

  try {
    cleanupPlaywrightAuthStateCacheForRun(runSlug);
  } catch (error) {
    collectFailure(failures, `${runSlug}:auth-state-cache`, error);
  }

  throwIfFailures(`Playwright harness cleanup failed for run ${runSlug}`, failures);
}

function throwIfFailures(context: string, failures: string[]): void {
  if (failures.length === 0) {
    return;
  }

  throw new Error(`${context}:\n- ${failures.join("\n- ")}`);
}

export async function cleanupStalePlaywrightHarnessState(): Promise<void> {
  const failures: string[] = [];

  for (const staleRun of listStalePlaywrightRuns()) {
    try {
      await cleanupPlaywrightHarnessStateForRun(staleRun.runSlug);
      removeRecordedPlaywrightRun(staleRun.runSlug);
    } catch (error) {
      collectFailure(
        failures,
        `${staleRun.runSlug} (${staleRun.reason})`,
        error
      );
    }
  }

  try {
    cleanupOrphanedPlaywrightAuthStateCaches();
  } catch (error) {
    collectFailure(failures, "orphaned-auth-state-cache", error);
  }

  throwIfFailures("Stale Playwright harness cleanup failed", failures);
}

export async function cleanupCurrentPlaywrightHarnessState(
  options: { removeRunRecordOnSuccess?: boolean } = {}
): Promise<void> {
  await cleanupPlaywrightHarnessStateForRun(playwrightRunSlug);

  if (options.removeRunRecordOnSuccess) {
    removeCurrentPlaywrightRunRecord();
  }
}

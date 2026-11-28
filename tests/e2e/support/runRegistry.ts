import {
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import {
  playwrightRunId,
  playwrightRunRegistryDirectory,
  playwrightRunSlug,
  resolvePlaywrightRunRecordPath,
} from "./env";

const STALE_REMOTE_RUN_MAX_AGE_MS = 12 * 60 * 60 * 1000;

type PlaywrightRunRecord = {
  version: 1;
  runId: string;
  runSlug: string;
  pid: number;
  hostname: string;
  cwd: string;
  createdAt: string;
  updatedAt: string;
};

export type RecordedPlaywrightRun = {
  runSlug: string;
  path: string;
  record: PlaywrightRunRecord | null;
  lastModifiedMs: number;
};

export type StalePlaywrightRun = {
  runSlug: string;
  reason: string;
  path: string;
};

function isPlaywrightRunRecord(value: unknown): value is PlaywrightRunRecord {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Partial<PlaywrightRunRecord>;

  return (
    candidate.version === 1 &&
    typeof candidate.runId === "string" &&
    typeof candidate.runSlug === "string" &&
    typeof candidate.pid === "number" &&
    Number.isFinite(candidate.pid) &&
    typeof candidate.hostname === "string" &&
    typeof candidate.cwd === "string" &&
    typeof candidate.createdAt === "string" &&
    typeof candidate.updatedAt === "string"
  );
}

function currentTimestamp(): string {
  return new Date().toISOString();
}

function resolveRegistryDirectory(cwd: string = process.cwd()): string {
  return join(cwd, playwrightRunRegistryDirectory);
}

function readRecordedRun(path: string): PlaywrightRunRecord | null {
  try {
    const raw = readFileSync(path, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    return isPlaywrightRunRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isFinite(pid) || pid <= 0) {
    return false;
  }

  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function registerCurrentPlaywrightRun(): void {
  const path = resolvePlaywrightRunRecordPath();
  const now = currentTimestamp();
  const existing = readRecordedRun(path);
  const record: PlaywrightRunRecord = {
    version: 1,
    runId: playwrightRunId,
    runSlug: playwrightRunSlug,
    pid: process.pid,
    hostname: hostname(),
    cwd: process.cwd(),
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  mkdirSync(resolveRegistryDirectory(), { recursive: true });
  writeFileSync(path, `${JSON.stringify(record, null, 2)}\n`, "utf8");
}

export function removeCurrentPlaywrightRunRecord(): void {
  rmSync(resolvePlaywrightRunRecordPath(), { force: true });
}

export function removeRecordedPlaywrightRun(runSlug: string): void {
  rmSync(resolvePlaywrightRunRecordPath(runSlug), { force: true });
}

export function listRecordedPlaywrightRuns(): RecordedPlaywrightRun[] {
  const directory = resolveRegistryDirectory();

  try {
    const entries = readdirSync(directory, { withFileTypes: true });

    return entries
      .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
      .map((entry) => {
        const path = join(directory, entry.name);
        const stat = statSync(path);
        const record = readRecordedRun(path);
        const runSlug = record?.runSlug || entry.name.replace(/\.json$/, "");

        return {
          runSlug,
          path,
          record,
          lastModifiedMs: stat.mtimeMs,
        };
      });
  } catch {
    return [];
  }
}

export function listStalePlaywrightRuns(
  now: number = Date.now()
): StalePlaywrightRun[] {
  const currentHostname = hostname();

  return listRecordedPlaywrightRuns()
    .filter((snapshot) => snapshot.runSlug !== playwrightRunSlug)
    .flatMap((snapshot) => {
      const ageMs = now - snapshot.lastModifiedMs;

      if (!snapshot.record) {
        return ageMs >= STALE_REMOTE_RUN_MAX_AGE_MS
          ? [
              {
                runSlug: snapshot.runSlug,
                reason: "invalid-record",
                path: snapshot.path,
              },
            ]
          : [];
      }

      if (snapshot.record.hostname === currentHostname) {
        if (isProcessAlive(snapshot.record.pid)) {
          return [];
        }

        return [
          {
            runSlug: snapshot.runSlug,
            reason: "dead-local-run",
            path: snapshot.path,
          },
        ];
      }

      return ageMs >= STALE_REMOTE_RUN_MAX_AGE_MS
        ? [
            {
              runSlug: snapshot.runSlug,
              reason: "expired-remote-run",
              path: snapshot.path,
            },
          ]
        : [];
    });
}

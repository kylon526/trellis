import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import nextEnv from "@next/env";
import { join, posix } from "node:path";

const { loadEnvConfig } = nextEnv;

loadEnvConfig(process.cwd());

if (!process.env.PLAYWRIGHT_RUN_ID?.trim()) {
  process.env.PLAYWRIGHT_RUN_ID = randomBytes(6).toString("hex");
}

const DEFAULT_PLAYWRIGHT_HOST = "127.0.0.1";
const DEFAULT_PLAYWRIGHT_PORT = 3317;

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const value = process.env[name];

  if (!value) {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer when set.`);
  }

  return parsed;
}

function stripTrailingSlash(value: string): string {
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

function readBaseURL(): string {
  const explicitBaseURL = process.env.PLAYWRIGHT_BASE_URL?.trim();

  if (!explicitBaseURL) {
    return `http://${playwrightHost}:${playwrightPort}`;
  }

  return stripTrailingSlash(new URL(explicitBaseURL).toString());
}

export const isCI = Boolean(process.env.CI);
export const playwrightHost =
  process.env.PLAYWRIGHT_HOST?.trim() || DEFAULT_PLAYWRIGHT_HOST;
export const playwrightPort = readPositiveIntegerEnv(
  "PLAYWRIGHT_PORT",
  DEFAULT_PLAYWRIGHT_PORT
);
export const playwrightBaseURL = readBaseURL();
export const playwrightLoginURL = `${playwrightBaseURL}/login`;
export const playwrightReadinessPathname = "/api/health";
export const playwrightReadinessURL = `${playwrightBaseURL}${playwrightReadinessPathname}`;
export const shouldManagePlaywrightServer =
  !process.env.PLAYWRIGHT_BASE_URL?.trim();
export const playwrightAuthStateDirectory = "tests/e2e/.auth";
export const playwrightLocalDirectory = "tests/e2e/.local";
export const playwrightRunRegistryDirectory = join(
  playwrightLocalDirectory,
  "runs"
);
export const playwrightAdminPasswordPath = join(
  playwrightLocalDirectory,
  "playwright-admin-password.txt"
);
export const defaultPlaywrightAuthBaseEmail = "admin@agent-authoring.test";
export const playwrightAuthBaseEmail =
  process.env.PLAYWRIGHT_AUTH_BASE_EMAIL?.trim() ||
  defaultPlaywrightAuthBaseEmail;
export const playwrightRunId =
  process.env.PLAYWRIGHT_RUN_ID?.trim() || "standalone";

function generatePlaywrightAdminPassword(): string {
  return randomBytes(24).toString("base64url");
}

export function resolvePlaywrightAdminPasswordAbsolutePath(
  cwd: string = process.cwd()
): string {
  return join(cwd, playwrightAdminPasswordPath);
}

export function readPersistedPlaywrightAdminPassword(
  cwd: string = process.cwd()
): string {
  const absolutePasswordPath = resolvePlaywrightAdminPasswordAbsolutePath(cwd);

  try {
    const existingPassword = readFileSync(absolutePasswordPath, "utf8").trim();

    if (existingPassword) {
      return existingPassword;
    }
  } catch {}

  mkdirSync(join(cwd, playwrightLocalDirectory), { recursive: true });

  const generatedPassword = generatePlaywrightAdminPassword();
  writeFileSync(absolutePasswordPath, `${generatedPassword}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });

  return generatedPassword;
}

export const playwrightAuthPassword = readPersistedPlaywrightAdminPassword();

function slugifyForFilename(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export const playwrightRunSlug = slugifyForFilename(playwrightRunId) || "run";
export const playwrightRunFixturePrefixMarker = "Playwright E2E Run ";

export function resolvePlaywrightAuthStateDirectory(
  runSlug: string = playwrightRunSlug
): string {
  return posix.join(playwrightAuthStateDirectory, runSlug);
}

export function resolvePlaywrightRunRecordPath(
  runSlug: string = playwrightRunSlug,
  cwd: string = process.cwd()
): string {
  return join(cwd, playwrightRunRegistryDirectory, `${runSlug}.json`);
}

function buildPlaywrightManagedAuthLocalPrefix(
  runSlug: string
): string {
  const normalizedRunSlug = slugifyForFilename(runSlug) || "run";
  const { localPart } = parseBaseAuthEmail(playwrightAuthBaseEmail);

  return `${localPart}+pw-run-${normalizedRunSlug}-`;
}

export function resolvePlaywrightManagedAuthEmail(scope: string): string {
  const normalizedScope = slugifyForFilename(scope) || "session";
  const { domain } = parseBaseAuthEmail(playwrightAuthBaseEmail);

  return `${buildPlaywrightManagedAuthLocalPrefix(playwrightRunSlug)}${normalizedScope}@${domain}`;
}

function parseBaseAuthEmail(email: string): { localPart: string; domain: string } {
  const normalizedEmail = email.trim().toLowerCase();
  const atIndex = normalizedEmail.lastIndexOf("@");

  if (atIndex <= 0 || atIndex === normalizedEmail.length - 1) {
    throw new Error(
      `PLAYWRIGHT_AUTH_BASE_EMAIL must be a valid email address when set. Received: ${email}`
    );
  }

  return {
    localPart: normalizedEmail.slice(0, atIndex).split("+")[0] || "admin",
    domain: normalizedEmail.slice(atIndex + 1),
  };
}

export function isPlaywrightRunAuthEmail(
  email: string,
  runSlug: string = playwrightRunSlug
): boolean {
  const normalizedEmail = email.trim().toLowerCase();

  if (!normalizedEmail) {
    return false;
  }

  const { domain } = parseBaseAuthEmail(playwrightAuthBaseEmail);
  const atIndex = normalizedEmail.lastIndexOf("@");

  if (atIndex <= 0) {
    return false;
  }

  const candidateLocalPart = normalizedEmail.slice(0, atIndex);
  const candidateDomain = normalizedEmail.slice(atIndex + 1);

  if (candidateDomain !== domain) {
    return false;
  }

  const expectedPrefix = buildPlaywrightManagedAuthLocalPrefix(runSlug);
  return candidateLocalPart.startsWith(expectedPrefix);
}

export function resolvePlaywrightWorkerAuthEmail(
  projectName: string,
  parallelIndex: number
): string {
  return resolvePlaywrightManagedAuthEmail(
    `${projectName}-worker-${parallelIndex}`
  );
}

export function resolvePlaywrightWorkerAuthStatePath(
  projectName: string,
  parallelIndex: number
): string {
  const normalizedProjectName = slugifyForFilename(projectName) || "project";
  return posix.join(
    resolvePlaywrightAuthStateDirectory(),
    `${normalizedProjectName}-worker-${parallelIndex}.json`
  );
}

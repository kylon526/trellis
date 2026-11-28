import { createClient } from "@supabase/supabase-js";
import { Pool } from "pg";
import {
  isPlaywrightRunAuthEmail,
} from "./env";

const ensuredUsers = new Map<string, Promise<void>>();
const authRetryDelaysMs = [250, 500, 1_000, 2_000];
let authDatabasePool: Pool | null = null;

type AuthUserRecord = {
  id: string;
  email?: string | null;
};

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(
      `${name} is required for Playwright auth-user provisioning. Source .env.local or export the variable before running E2E tests.`
    );
  }

  return value;
}

function requireDatabaseUrl(): string {
  const value = process.env.DATABASE_URL?.trim() || process.env.DB_URL?.trim();

  if (!value) {
    throw new Error(
      "DATABASE_URL or DB_URL is required for Playwright auth-user provisioning. Source .env.local or export the variable before running E2E tests."
    );
  }

  return value;
}

function createAdminClient() {
  return createClient(
    requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
    requireEnv("SUPABASE_SERVICE_ROLE_KEY"),
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    }
  );
}

function createAnonClient() {
  return createClient(
    requireEnv("NEXT_PUBLIC_SUPABASE_URL"),
    requireEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    }
  );
}

function getAuthDatabasePool(): Pool {
  if (!authDatabasePool) {
    authDatabasePool = new Pool({
      connectionString: requireDatabaseUrl(),
      max: 4,
    });
  }

  return authDatabasePool;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getErrorMessage(error: unknown): string {
  if (!error) {
    return "Unknown error";
  }

  if (typeof error === "string") {
    return error;
  }

  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) {
      return message;
    }
  }

  return String(error);
}

function getErrorStatus(error: unknown): number | null {
  if (!error || typeof error !== "object" || !("status" in error)) {
    return null;
  }

  const status = (error as { status?: unknown }).status;
  return typeof status === "number" && Number.isFinite(status) ? status : null;
}

function isRetryableAuthError(error: unknown): boolean {
  const status = getErrorStatus(error);

  if (status !== null && status >= 500) {
    return true;
  }

  const message = getErrorMessage(error).toLowerCase();

  return [
    "database error",
    "failed to connect",
    "cannot assign requested address",
    "unexpected_failure",
    "failed to fetch",
    "fetch failed",
    "network",
    "timeout",
  ].some((fragment) => message.includes(fragment));
}

function isUserNotFoundError(error: unknown): boolean {
  const status = getErrorStatus(error);

  if (status === 404) {
    return true;
  }

  const message = getErrorMessage(error).toLowerCase();
  return message.includes("user not found");
}

async function withAuthRetries<T>(
  operation: string,
  fn: () => Promise<T>
): Promise<T> {
  let attempt = 0;
  let lastError: unknown = null;

  while (attempt <= authRetryDelaysMs.length) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;

      if (
        !isRetryableAuthError(error) ||
        attempt >= authRetryDelaysMs.length
      ) {
        throw error;
      }

      await sleep(authRetryDelaysMs[attempt]);
      attempt += 1;
    }
  }

  throw new Error(
    `${operation} failed after retries: ${getErrorMessage(lastError)}`
  );
}

async function credentialsAlreadyWork(
  email: string,
  password: string
): Promise<boolean> {
  return withAuthRetries("verify Playwright auth credentials", async () => {
    const supabase = createAnonClient();
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (!error) {
      await supabase.auth.signOut().catch(() => undefined);
      return true;
    }

    if (isRetryableAuthError(error)) {
      throw error;
    }

    return false;
  });
}

async function findExistingUser(email: string): Promise<AuthUserRecord | null> {
  const { rows } = await getAuthDatabasePool().query<AuthUserRecord>(
    `
      select id, email
      from auth.users
      where lower(email) = $1
      limit 1
    `,
    [email.trim().toLowerCase()]
  );

  return rows[0] ?? null;
}

async function listTrackedUsers(): Promise<AuthUserRecord[]> {
  const { rows } = await getAuthDatabasePool().query<AuthUserRecord>(
    `
      select id, email
      from auth.users
      where email is not null
      order by created_at asc
    `
  );

  return rows;
}

export async function ensurePlaywrightAuthUser(
  email: string,
  password: string
): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  const existingPromise = ensuredUsers.get(normalizedEmail);

  if (existingPromise) {
    await existingPromise;
    return;
  }

  const ensurePromise = ensurePlaywrightAuthUserInternal(
    normalizedEmail,
    password
  );
  ensuredUsers.set(normalizedEmail, ensurePromise);

  try {
    await ensurePromise;
  } catch (error) {
    ensuredUsers.delete(normalizedEmail);
    throw error;
  }
}

async function ensurePlaywrightAuthUserInternal(
  email: string,
  password: string
): Promise<void> {
  if (await credentialsAlreadyWork(email, password)) {
    return;
  }

  const supabase = createAdminClient();
  const createResult = await withAuthRetries(
    `create Playwright auth user ${email}`,
    async () => {
      const result = await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });

      if (result.error && isRetryableAuthError(result.error)) {
        throw result.error;
      }

      return result;
    }
  );

  if (!createResult.error) {
    return;
  }

  const existingUser = await findExistingUser(email);

  if (!existingUser) {
    throw createResult.error;
  }

  const updateResult = await withAuthRetries(
    `update Playwright auth user ${email}`,
    async () => {
      const result = await supabase.auth.admin.updateUserById(existingUser.id, {
        email,
        password,
        email_confirm: true,
      });

      if (result.error && isRetryableAuthError(result.error)) {
        throw result.error;
      }

      return result;
    }
  );

  if (updateResult.error) {
    throw updateResult.error;
  }
}

async function deleteAuthUser(
  supabase: ReturnType<typeof createAdminClient>,
  user: AuthUserRecord
): Promise<void> {
  const email = user.email?.trim().toLowerCase() || "";
  const result = await withAuthRetries(
    `delete Playwright auth user ${email || user.id}`,
    async () => {
      const deletion = await supabase.auth.admin.deleteUser(user.id);

      if (deletion.error && isRetryableAuthError(deletion.error)) {
        throw deletion.error;
      }

      return deletion;
    }
  );

  if (result.error && !isUserNotFoundError(result.error)) {
    throw result.error;
  }

  if (email) {
    ensuredUsers.delete(email);
  }
}

async function cleanupMatchingUsers(
  predicate: (user: AuthUserRecord) => boolean
): Promise<void> {
  const supabase = createAdminClient();
  const users = await listTrackedUsers();

  for (const user of users) {
    const email = user.email?.trim().toLowerCase();

    if (!email || !predicate(user)) {
      continue;
    }

    await deleteAuthUser(supabase, user);
  }
}

export async function cleanupPlaywrightAuthUsersForRun(
  runSlug: string
): Promise<void> {
  await cleanupMatchingUsers((user) => {
    const email = user.email?.trim().toLowerCase() || "";
    return isPlaywrightRunAuthEmail(email, runSlug);
  });

  ensuredUsers.clear();
}

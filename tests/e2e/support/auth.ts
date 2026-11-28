import { createBrowserClient } from "@supabase/ssr";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { type Browser, type Page } from "@playwright/test";
import {
  playwrightAdminPasswordPath,
  playwrightAuthPassword,
  playwrightBaseURL,
  resolvePlaywrightManagedAuthEmail,
  resolvePlaywrightWorkerAuthEmail,
  resolvePlaywrightWorkerAuthStatePath,
} from "./env";
import { ensurePlaywrightAuthUser } from "./authUsers";

const LOGIN_PATHNAME = "/login";

export type StudioCredentials = {
  email: string;
  password: string;
};

let sessionIdentityCounter = 0;

function createCausedError(message: string, cause: unknown): Error {
  const error = new Error(message) as Error & { cause?: unknown };
  error.cause = cause;
  return error;
}

function getEphemeralStudioCredentials(purpose: string): StudioCredentials {
  sessionIdentityCounter += 1;

  return {
    email: resolvePlaywrightManagedAuthEmail(
      `${purpose}-${process.pid}-${sessionIdentityCounter}`
    ),
    password: playwrightAuthPassword,
  };
}

function getWorkerCredentials(
  projectName: string,
  parallelIndex: number
): StudioCredentials {
  return {
    email: resolvePlaywrightWorkerAuthEmail(projectName, parallelIndex),
    password: playwrightAuthPassword,
  };
}

function getSessionBootstrapCredentials(): StudioCredentials {
  return getEphemeralStudioCredentials("session-bootstrap");
}

export function getWorkerStudioCredentials(
  projectName: string,
  parallelIndex: number
): StudioCredentials {
  return getWorkerCredentials(projectName, parallelIndex);
}

function requireSupabaseEnv(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(
      `${name} is required for Playwright auth bootstrapping. Source .env.local or export the variable before running E2E tests.`
    );
  }

  return value;
}

async function populateReactControlledField(
  page: Page,
  placeholder: string,
  value: string
): Promise<void> {
  const field = page.getByPlaceholder(placeholder);

  await field.fill(value);

  await field.evaluate((element, nextValue) => {
    const input = element as HTMLInputElement;
    const descriptor = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    );

    descriptor?.set?.call(input, nextValue);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

async function loginToStudio(
  page: Page,
  credentials: StudioCredentials
): Promise<void> {
  await page.goto(LOGIN_PATHNAME);

  if (!new URL(page.url()).pathname.startsWith(LOGIN_PATHNAME)) {
    return;
  }

  const emailField = page.getByPlaceholder("Email address...");
  const passwordField = page.getByPlaceholder("Access password...");
  const submitButton = page.getByRole("button", { name: /access trellis/i });

  await populateReactControlledField(page, "Email address...", credentials.email);
  await populateReactControlledField(
    page,
    "Access password...",
    credentials.password
  );

  if (!(await submitButton.isEnabled())) {
    await populateReactControlledField(page, "Email address...", "");
    await populateReactControlledField(page, "Access password...", "");
    await emailField.click();
    await emailField.pressSequentially(credentials.email);
    await passwordField.click();
    await passwordField.pressSequentially(credentials.password);
    await emailField.evaluate((element) => {
      const input = element as HTMLInputElement;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await passwordField.evaluate((element) => {
      const input = element as HTMLInputElement;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  await submitButton.click();

  try {
    await page.waitForURL((url) => !url.pathname.startsWith(LOGIN_PATHNAME), {
      timeout: 15_000,
    });
  } catch (error) {
    const loginFailed = await page
      .getByText("Incorrect password.")
      .isVisible()
      .catch(() => false);

    if (loginFailed) {
      throw createCausedError(
        `Studio login failed. Check the persisted Playwright auth password in ${playwrightAdminPasswordPath} against the run-owned Playwright auth user.`,
        error
      );
    }

    throw createCausedError(
      `Expected the Studio to leave ${LOGIN_PATHNAME} after authentication, but it stayed on ${page.url()}.`,
      error
    );
  }
}

async function loginAsPlaywrightUser(
  page: Page,
  credentials: StudioCredentials = getEphemeralStudioCredentials(
    "interactive-login"
  )
): Promise<void> {
  await ensurePlaywrightAuthUser(credentials.email, credentials.password);
  await loginToStudio(page, credentials);
}

function normalizeSameSite(
  value: string | boolean | undefined
): "Lax" | "Strict" | "None" {
  if (value === "strict") return "Strict";
  if (value === "none") return "None";
  return "Lax";
}

async function establishStudioSession(
  page: Page,
  credentials: StudioCredentials
): Promise<void> {
  const supabaseUrl = requireSupabaseEnv("NEXT_PUBLIC_SUPABASE_URL");
  const supabaseAnonKey = requireSupabaseEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  const cookieJar = new Map<
    string,
    {
      value: string;
      options?: {
        domain?: string;
        path?: string;
        secure?: boolean;
        httpOnly?: boolean;
        sameSite?: string | boolean;
      };
    }
  >();

  const supabase = createBrowserClient(supabaseUrl, supabaseAnonKey, {
    isSingleton: false,
    cookies: {
      getAll() {
        return Array.from(cookieJar.entries()).map(([name, cookie]) => ({
          name,
          value: cookie.value,
        }));
      },
      setAll(cookiesToSet) {
        for (const cookie of cookiesToSet) {
          cookieJar.set(cookie.name, {
            value: cookie.value,
            options: cookie.options,
          });
        }
      },
    },
  });

  const { error } = await supabase.auth.signInWithPassword({
    email: credentials.email,
    password: credentials.password,
  });

  if (error) {
    throw new Error(
      `Failed to sign in as ${credentials.email} for Playwright setup: ${error.message}`
    );
  }

  await page.context().clearCookies();
  await page.context().addCookies(
    Array.from(cookieJar.entries()).map(([name, cookie]) => {
      const sharedCookie = {
        name,
        value: cookie.value,
        secure: cookie.options?.secure ?? false,
        httpOnly: cookie.options?.httpOnly ?? false,
        sameSite: normalizeSameSite(cookie.options?.sameSite),
      };

      if (cookie.options?.domain) {
        return {
          ...sharedCookie,
          domain: cookie.options.domain,
          path: cookie.options?.path || "/",
        };
      }

      return {
        ...sharedCookie,
        url: playwrightBaseURL,
      };
    })
  );
}

async function establishPlaywrightSession(
  page: Page,
  credentials: StudioCredentials = getSessionBootstrapCredentials()
): Promise<StudioCredentials> {
  await ensurePlaywrightAuthUser(credentials.email, credentials.password);
  await establishStudioSession(page, credentials);
  return credentials;
}

async function ensureAuthenticatedPlaywrightSession(
  page: Page
): Promise<void> {
  await page.goto("/");

  if (!new URL(page.url()).pathname.startsWith(LOGIN_PATHNAME)) {
    const organizationsResponse = await page.request.get("/api/organizations");

    if (organizationsResponse.ok()) {
      return;
    }

    throw new Error(
      `Expected an authenticated Playwright session, but /api/organizations returned HTTP ${organizationsResponse.status()}. Verify the persisted Playwright auth password in ${playwrightAdminPasswordPath} and let the harness recreate the worker auth state.`
    );
  }

  throw new Error(
    `Expected an authenticated Playwright session, but the browser was redirected to /login. Verify the persisted Playwright auth password in ${playwrightAdminPasswordPath} and let the harness recreate the worker auth state.`
  );
}

async function hasValidPlaywrightSession(
  browser: Browser,
  storageStatePath: string
): Promise<boolean> {
  const context = await browser.newContext({
    baseURL: playwrightBaseURL,
    storageState: storageStatePath,
  });
  const page = await context.newPage();

  try {
    await ensureAuthenticatedPlaywrightSession(page);
    return true;
  } catch {
    return false;
  } finally {
    await context.close();
  }
}

async function ensureWorkerStorageState(
  browser: Browser,
  projectName: string,
  parallelIndex: number
): Promise<string> {
  const credentials = getWorkerStudioCredentials(projectName, parallelIndex);
  const storageStatePath = resolvePlaywrightWorkerAuthStatePath(
    projectName,
    parallelIndex
  );

  mkdirSync(dirname(storageStatePath), { recursive: true });
  await ensurePlaywrightAuthUser(credentials.email, credentials.password);

  if (await hasValidPlaywrightSession(browser, storageStatePath).catch(() => false)) {
    return storageStatePath;
  }

  const context = await browser.newContext({
    baseURL: playwrightBaseURL,
  });
  const page = await context.newPage();

  try {
    await establishStudioSession(page, credentials);
    await ensureAuthenticatedPlaywrightSession(page);
    await context.storageState({ path: storageStatePath });
    return storageStatePath;
  } finally {
    await context.close();
  }
}

export {
  ensureAuthenticatedPlaywrightSession,
  ensureWorkerStorageState,
  establishPlaywrightSession,
  loginAsPlaywrightUser,
};

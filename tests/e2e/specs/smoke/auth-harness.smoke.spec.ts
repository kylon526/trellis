import { expect, test } from "@playwright/test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  playwrightAdminPasswordPath,
  playwrightAuthBaseEmail,
  playwrightAuthPassword,
  playwrightRunSlug,
  readPersistedPlaywrightAdminPassword,
  resolvePlaywrightAdminPasswordAbsolutePath,
  resolvePlaywrightWorkerAuthEmail,
  resolvePlaywrightWorkerAuthStatePath,
} from "../../support/env";

test("worker auth identities and storage-state paths are derived per project and worker", async () => {
  const normalizedEmail = playwrightAuthBaseEmail.trim().toLowerCase();
  const atIndex = normalizedEmail.lastIndexOf("@");
  const localPart = normalizedEmail.slice(0, atIndex).split("+")[0] || "admin";
  const domain = normalizedEmail.slice(atIndex + 1);

  expect(resolvePlaywrightWorkerAuthEmail("Desktop Chrome / Smoke", 3)).toBe(
    `${localPart}+pw-run-${playwrightRunSlug}-desktop-chrome-smoke-worker-3@${domain}`
  );
  expect(resolvePlaywrightWorkerAuthStatePath("Desktop Chrome / Smoke", 3)).toBe(
    `tests/e2e/.auth/${playwrightRunSlug}/desktop-chrome-smoke-worker-3.json`
  );
});

test("playwright auth password is persisted under .local and reused across reads", async () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "trellis-playwright-env-"));

  try {
    const firstPassword = readPersistedPlaywrightAdminPassword(tempRoot);
    const passwordFile = resolvePlaywrightAdminPasswordAbsolutePath(tempRoot);

    expect(passwordFile.endsWith(playwrightAdminPasswordPath)).toBeTruthy();
    expect(readFileSync(passwordFile, "utf8").trim()).toBe(firstPassword);
    expect(readPersistedPlaywrightAdminPassword(tempRoot)).toBe(firstPassword);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("playwright auth password is backed by the persisted .local file", async () => {
  expect(
    readFileSync(resolvePlaywrightAdminPasswordAbsolutePath(), "utf8").trim()
  ).toBe(playwrightAuthPassword);
});

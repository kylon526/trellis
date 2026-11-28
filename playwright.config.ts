import { spawnSync } from "node:child_process";
import { defineConfig, devices } from "@playwright/test";
import {
  isCI,
  playwrightBaseURL,
  playwrightHost,
  playwrightPort,
  playwrightReadinessURL,
  shouldManagePlaywrightServer,
} from "./tests/e2e/support/env";
import { registerCurrentPlaywrightRun } from "./tests/e2e/support/runRegistry";

const smokeSpecMatch = /specs\/smoke\/.*\.spec\.ts/;
const configuredWorkers = process.env.PLAYWRIGHT_WORKERS?.trim();
const parsedWorkers = configuredWorkers
  ? Number.parseInt(configuredWorkers, 10)
  : null;
const defaultWorkers = isCI ? 1 : 2;
const managedServerPortProbeFlag = "PLAYWRIGHT_MANAGED_SERVER_PORT_CHECK_DONE";

registerCurrentPlaywrightRun();

function assertManagedPlaywrightPortIsAvailable(): void {
  if (
    !shouldManagePlaywrightServer ||
    isCI ||
    process.env[managedServerPortProbeFlag] === "1"
  ) {
    return;
  }

  function probeManagedPortListener(): string | null {
    const probe = spawnSync(
      "lsof",
      ["-nP", `-iTCP:${playwrightPort}`, "-sTCP:LISTEN"],
      { encoding: "utf8" }
    );

    if (probe.error) {
      const error = probe.error as NodeJS.ErrnoException;

      if (error.code === "ENOENT") {
        return null;
      }

      throw probe.error;
    }

    if (probe.status === 0 && probe.stdout.trim()) {
      return probe.stdout.trim();
    }

    if (probe.status !== 0 && probe.status !== 1) {
      throw new Error(
        `Failed to probe port ${playwrightPort} before starting the Playwright web server: ${probe.stderr.trim() || "unknown error"}`
      );
    }

    return null;
  }

  let listenerSnapshot = probeManagedPortListener();

  // Give recently-exiting local servers a moment to release the port before failing.
  for (let attempt = 0; listenerSnapshot && attempt < 8; attempt += 1) {
    spawnSync("sh", ["-lc", "sleep 0.25"], { stdio: "ignore" });
    listenerSnapshot = probeManagedPortListener();
  }

  if (listenerSnapshot) {
    throw new Error(
      [
        `Playwright cannot manage its local server because port ${playwrightPort} is already in use.`,
        `Either stop the existing process, set PLAYWRIGHT_PORT to a different port, or set PLAYWRIGHT_BASE_URL to explicitly target an already-running environment.`,
        "",
        listenerSnapshot,
      ].join("\n")
    );
  }

  process.env[managedServerPortProbeFlag] = "1";
}

if (
  parsedWorkers !== null &&
  (!Number.isFinite(parsedWorkers) || parsedWorkers <= 0)
) {
  throw new Error("PLAYWRIGHT_WORKERS must be a positive integer when set.");
}

assertManagedPlaywrightPortIsAvailable();

export default defineConfig({
  testDir: "./tests/e2e",
  globalTeardown: "./tests/e2e/teardown/globalTeardown.ts",
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: parsedWorkers ?? defaultWorkers,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: isCI
    ? [
        ["list"],
        ["html", { open: "never" }],
        ["junit", { outputFile: "test-results/e2e/results.xml" }],
      ]
    : [["list"], ["html", { open: "never" }]],
  outputDir: "test-results/e2e/artifacts",
  use: {
    baseURL: playwrightBaseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    testIdAttribute: "data-testid",
    actionTimeout: 10_000,
    navigationTimeout: 15_000,
  },
  projects: [
    {
      name: "setup",
      testMatch: /.*\.setup\.ts/,
    },
    {
      name: "chromium",
      dependencies: ["setup"],
      use: {
        ...devices["Desktop Chrome"],
      },
    },
    {
      name: "firefox",
      dependencies: ["setup"],
      testMatch: smokeSpecMatch,
      use: {
        ...devices["Desktop Firefox"],
      },
    },
    {
      name: "webkit",
      dependencies: ["setup"],
      testMatch: smokeSpecMatch,
      use: {
        ...devices["Desktop Safari"],
      },
    },
  ],
  webServer: shouldManagePlaywrightServer
    ? {
        command: `npm run build && npx next start --hostname ${playwrightHost} --port ${playwrightPort}`,
        url: playwrightReadinessURL,
        reuseExistingServer: false,
        stdout: "pipe",
        stderr: "pipe",
        timeout: 120_000,
      }
    : undefined,
});

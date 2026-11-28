import { test as base, expect, type Page } from "@playwright/test";
import { TrellisApp } from "./pom";
import {
  ensureWorkerStorageState,
  getWorkerStudioCredentials,
  loginAsPlaywrightUser,
  type StudioCredentials,
} from "./support/auth";
import { PageFailurePolicy } from "./support/failurePolicy";
import {
  primeStudioBrowserState,
  type BaselineHierarchy,
} from "./support/testData";
import { TrellisTestDataApi } from "./support/testDataApi";

function toSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 16);
}

type ScopeMode = "baseline" | "isolated";

type StudioFixtures = {
  scopeMode: ScopeMode;
  scopeHierarchy: BaselineHierarchy;
  authenticatedPage: Page;
  app: TrellisApp;
  baselineHierarchy: BaselineHierarchy;
  isolatedHierarchy: BaselineHierarchy;
  failurePolicy: PageFailurePolicy;
  loginToStudio: () => Promise<void>;
  testData: TrellisTestDataApi;
};

type StudioWorkerFixtures = {
  workerStorageStatePath: string;
  workerCredentials: StudioCredentials;
};

export const test = base.extend<StudioFixtures, StudioWorkerFixtures>({
  workerCredentials: [
    async ({}, runWithFixture, workerInfo) => {
      await runWithFixture(
        getWorkerStudioCredentials(
          workerInfo.project.name,
          workerInfo.parallelIndex
        )
      );
    },
    { scope: "worker" },
  ],
  workerStorageStatePath: [
    async ({ browser }, runWithFixture, workerInfo) => {
      const storageStatePath = await ensureWorkerStorageState(
        browser,
        workerInfo.project.name,
        workerInfo.parallelIndex
      );
      await runWithFixture(storageStatePath);
    },
    { scope: "worker" },
  ],
  storageState: async ({ workerStorageStatePath }, runWithFixture) => {
    await runWithFixture(workerStorageStatePath);
  },
  scopeMode: ["baseline", { option: true }],
  failurePolicy: [
    async ({ page }, runWithFixture) => {
      const policy = new PageFailurePolicy(page);
      policy.attach();

      try {
        await runWithFixture(policy);
      } finally {
        policy.detach();
        await policy.assertNoFailures();
      }
    },
    { auto: true },
  ],
  testData: async (
    { page, failurePolicy, workerCredentials },
    runWithFixture,
    testInfo
  ) => {
    const namespace = toSlug(
      `${testInfo.project.name} ${testInfo.titlePath.slice(1).join(" ")}`
    );
    void page;
    const testData = new TrellisTestDataApi(namespace, workerCredentials);

    try {
      await runWithFixture(testData);
    } finally {
      failurePolicy.detach();
      await page.goto("about:blank").catch(() => undefined);
      testData.clearBoundHierarchy();
      await testData.cleanupTrackedResources();
    }
  },
  scopeHierarchy: async ({ page, testData, scopeMode }, runWithFixture) => {
    const hierarchy =
      scopeMode === "isolated"
        ? await testData.createIsolatedHierarchy()
        : await testData.ensureBaselineHierarchy();

    if (scopeMode === "baseline") {
      await testData.resetBaselineProjectData();
    }

    testData.bindHierarchy(hierarchy);
    await primeStudioBrowserState(page, { hierarchy });
    await runWithFixture(hierarchy);
  },
  baselineHierarchy: async ({ testData }, runWithFixture) => {
    const hierarchy = await testData.ensureBaselineHierarchy();
    await runWithFixture(hierarchy);
  },
  isolatedHierarchy: async ({ testData }, runWithFixture) => {
    const hierarchy = await testData.createIsolatedHierarchy();
    await runWithFixture(hierarchy);
  },
  authenticatedPage: async ({ page, scopeHierarchy }, runWithFixture) => {
    void scopeHierarchy;
    await runWithFixture(page);
  },
  app: async ({ authenticatedPage, scopeHierarchy }, runWithFixture) => {
    await runWithFixture(new TrellisApp(authenticatedPage, scopeHierarchy.project.id));
  },
  loginToStudio: async ({ page, workerCredentials }, runWithFixture) => {
    await runWithFixture(async () => {
      await loginAsPlaywrightUser(page, workerCredentials);
    });
  },
});

export { expect };

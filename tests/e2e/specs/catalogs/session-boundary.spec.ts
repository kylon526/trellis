import type { Browser, Page } from "@playwright/test";
import { expect, test } from "../../fixtures";
import { TrellisApp } from "../../pom";
import {
  establishPlaywrightSession,
  type StudioCredentials,
} from "../../support/auth";

test.use({ scopeMode: "isolated" });

async function waitForRouteSettled(page: Page) {
  await page.waitForLoadState("networkidle");
}

test("user can sign out from the catalog shell and is blocked from protected catalog routes afterward", async ({
  browser,
  failurePolicy,
  scopeHierarchy,
  workerCredentials,
}) => {
  failurePolicy.allowConsoleMessage(/AuthSessionMissingError: Auth session missing!/);

  const escapedProjectId = scopeHierarchy.project.id.replace(
    /[.*+?^${}()|[\]\\]/g,
    "\\$&"
  );
  const isolatedApp = await createIsolatedStudioApp(browser, workerCredentials);

  try {
    await isolatedApp.page.goto(`/projects/${scopeHierarchy.project.id}`);
    await waitForRouteSettled(isolatedApp.page);
    await isolatedApp.app.agents.expectPathname(
      new RegExp(`/projects/${escapedProjectId}/skills$`)
    );
    await isolatedApp.app.agents.header.expectVisible();
    await isolatedApp.app.agents.sidebar.expectVisible();

    await isolatedApp.app.agents.header.openUserMenu();
    await expect(isolatedApp.app.agents.header.userMenu()).toBeVisible();
    await isolatedApp.app.agents.header.signOutButton().click();
    await waitForRouteSettled(isolatedApp.page);

    await isolatedApp.app.login.expectPathname("/login");
    await expect(isolatedApp.app.login.heading()).toBeVisible();
    await expect(isolatedApp.app.login.emailField()).toBeVisible();
    await expect(isolatedApp.app.login.passwordField()).toBeVisible();

    await isolatedApp.page.goto(`/projects/${scopeHierarchy.project.id}`);
    await waitForRouteSettled(isolatedApp.page);
    await isolatedApp.app.login.expectPathname("/login");
    await expect(isolatedApp.app.login.heading()).toBeVisible();
  } finally {
    await isolatedApp.context.close();
  }
});

async function createIsolatedStudioApp(
  browser: Browser,
  credentials: StudioCredentials
) {
  const context = await browser.newContext({
    storageState: {
      cookies: [],
      origins: [],
    },
  });
  const page = await context.newPage();
  await establishPlaywrightSession(page, credentials);
  return {
    context,
    page,
    app: new TrellisApp(page),
  };
}

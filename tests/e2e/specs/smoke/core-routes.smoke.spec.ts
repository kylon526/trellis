import type { Page } from "@playwright/test";
import { test, expect } from "../../fixtures";

test.use({ scopeMode: "isolated" });

async function waitForRouteSettled(page: Page) {
  await page.waitForLoadState("networkidle");
}

function allowSmokeSupabaseAbortNoise(failurePolicy: {
  allowConsoleMessage: (matcher: string | RegExp) => void;
  allowPageError: (matcher: string | RegExp) => void;
}) {
  failurePolicy.allowConsoleMessage(/TypeError: Failed to fetch/);
  failurePolicy.allowConsoleMessage(/TypeError: Load failed/);
  failurePolicy.allowConsoleMessage(/AuthRetryableFetchError: Failed to fetch/);
  failurePolicy.allowConsoleMessage(/Failed to fetch ownership hierarchy/);
  failurePolicy.allowConsoleMessage(/Failed to fetch system tree:/);
  failurePolicy.allowPageError(/due to access control checks\./);
}

test("core authenticated route surfaces render with an isolated scope", async ({
  app,
  authenticatedPage,
  failurePolicy,
  scopeHierarchy,
}) => {
  allowSmokeSupabaseAbortNoise(failurePolicy);

  await app.agents.goto();
  await waitForRouteSettled(authenticatedPage);
  await app.agents.expectPathname(`/projects/${scopeHierarchy.project.id}/agents`);

  await app.agents.header.openScopeDialog();
  await app.agents.header.scopeDialog.expectVisible();
  await expect(
    app.agents.header.scopeDialog.organizationRow(
      scopeHierarchy.organization.name
    )
  ).toBeVisible();
  await expect(
    app.agents.header.scopeDialog.projectRow(scopeHierarchy.project.name)
  ).toBeVisible();
  await app.agents.header.scopeDialog.closeButton().click();
  await expect(app.agents.header.scopeDialog.root).toBeHidden();

  await app.skills.goto();
  await waitForRouteSettled(authenticatedPage);
  await app.skills.expectPathname(`/projects/${scopeHierarchy.project.id}/skills`);
  await expect(app.skills.heading()).toBeVisible();

  await app.skills.sidebar.agentsLink().click();
  await app.agents.expectPathname(`/projects/${scopeHierarchy.project.id}/agents`);
  await expect(app.agents.heading()).toBeVisible();

  await app.mcpServers.goto();
  await waitForRouteSettled(authenticatedPage);
  await app.mcpServers.expectPathname(`/projects/${scopeHierarchy.project.id}/mcp-servers`);
  await expect(app.mcpServers.heading()).toBeVisible();

  await authenticatedPage.getByTestId("sidebar-link-playground").click();
  await expect(authenticatedPage.getByRole("heading", { name: "Playground", exact: true })).toBeVisible();
  const playgroundResources = authenticatedPage.getByRole("region", { name: "Playground resources", exact: true });
  await expect(playgroundResources).toBeVisible();
  // The isolated project has no resources, so the catalog shows its empty state instead of search.
  await expect(playgroundResources.getByRole("status")).toContainText("Nothing to test yet");

});

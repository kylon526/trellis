import type { Page } from "@playwright/test";
import { test, expect } from "../../fixtures";

test.use({ scopeMode: "isolated" });

async function waitForRouteSettled(page: Page) {
  await page.waitForLoadState("networkidle");
}

async function ensureScopeDialogOpen(openScopeDialog: () => Promise<void>) {
  await openScopeDialog();
}

test("scope selector supports hierarchy create, rename, and cascading delete", async ({
  app,
  authenticatedPage,
  failurePolicy,
  testData,
  scopeHierarchy,
}, testInfo) => {
  failurePolicy.allowConsoleMessage(
    /Failed to fetch system tree: TypeError: Failed to fetch/
  );

  const suffix = `${testInfo.parallelIndex}-${Date.now().toString(36)}`;
  const organizationName = testData.buildNamespacedName(`Scope Org ${suffix}`);
  const projectName = testData.buildNamespacedName(`Scope Project ${suffix}`);
  const renamedOrganizationName = `${organizationName} Renamed`;
  const renamedProjectName = `${projectName} Renamed`;

  await authenticatedPage.goto(`/projects/${scopeHierarchy.project.id}`);
  await waitForRouteSettled(authenticatedPage);
  await ensureScopeDialogOpen(() => app.agents.header.openScopeDialog());
  await app.agents.header.scopeDialog.expectVisible();

  await app.agents.header.scopeDialog.createOrganizationButton().click();
  await app.agents.identityDialog.expectVisible();
  await app.agents.identityDialog.fill(
    organizationName,
    "Playwright scoping organization fixture."
  );
  await app.agents.identityDialog.submitButton().click();
  await expect(app.agents.identityDialog.root).toBeHidden();
  await expect(
    app.agents.header.scopeDialog.organizationRow(organizationName)
  ).toHaveAttribute("aria-pressed", "true");

  const createdOrganization = (await testData.listOrganizations()).find(
    (organization) => organization.name === organizationName
  );
  expect(createdOrganization).toBeDefined();
  if (!createdOrganization) {
    throw new Error(`Failed to find created organization "${organizationName}".`);
  }
  testData.trackOrganizationForCleanup(createdOrganization.id);

  await app.agents.header.scopeDialog.createProjectButton().click();
  await app.agents.identityDialog.expectVisible();
  await app.agents.identityDialog.fill(
    projectName,
    "Playwright scoping project fixture."
  );
  await app.agents.identityDialog.submitButton().click();
  await expect(app.agents.identityDialog.root).toBeHidden();
  await waitForRouteSettled(authenticatedPage);
  const createdProject = (await testData.listProjects(createdOrganization.id)).find(
    (project) => project.name === projectName
  );
  expect(createdProject).toBeDefined();
  if (!createdProject) {
    throw new Error(`Failed to find created project "${projectName}".`);
  }
  await app.skills.expectPathname(`/projects/${createdProject.id}/skills`);
  await expect(app.skills.heading()).toBeVisible();
  await expect.poll(() => authenticatedPage.evaluate(() => localStorage.getItem("selectedProjectId"))).toBe(createdProject.id);

  await ensureScopeDialogOpen(() => app.agents.header.openScopeDialog());
  await expect(
    app.agents.header.scopeDialog.organizationRow(organizationName)
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    app.agents.header.scopeDialog.projectRow(projectName)
  ).toHaveAttribute("aria-pressed", "true");

  await app.agents.header.scopeDialog.organizationEditButton(organizationName).click();
  await app.agents.identityDialog.expectVisible();
  await app.agents.identityDialog.fill(
    renamedOrganizationName,
    "Renamed Playwright scoping organization fixture."
  );
  await app.agents.identityDialog.submitButton().click();
  await expect(app.agents.identityDialog.root).toBeHidden();
  await expect(
    app.agents.header.scopeDialog.organizationRow(renamedOrganizationName)
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    app.agents.header.scopeDialog.organizationEditButton(organizationName)
  ).toHaveCount(0);

  await app.agents.header.scopeDialog.projectEditButton(projectName).click();
  await app.agents.identityDialog.expectVisible();
  await app.agents.identityDialog.fill(
    renamedProjectName,
    "Renamed Playwright scoping project fixture."
  );
  await app.agents.identityDialog.submitButton().click();
  await expect(app.agents.identityDialog.root).toBeHidden();
  await expect(
    app.agents.header.scopeDialog.projectRow(renamedProjectName)
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    app.agents.header.scopeDialog.projectEditButton(projectName)
  ).toHaveCount(0);

  await app.agents.header.scopeDialog.organizationEditButton(renamedOrganizationName).click();
  await app.agents.identityDialog.expectVisible();
  await app.agents.identityDialog.deleteButton().click();
  await app.agents.deleteDialog.expectVisible();
  await app.agents.deleteDialog.confirmField().fill(renamedOrganizationName);
  await app.agents.deleteDialog.submitButton().click();
  await expect(app.agents.deleteDialog.root).toBeHidden();
  await waitForRouteSettled(authenticatedPage);
  await app.skills.expectPathname(`/projects/${scopeHierarchy.project.id}/skills`);

  await expect(
    app.agents.header.scopeDialog.organizationRow(renamedOrganizationName)
  ).toHaveCount(0);
  await expect(
    app.agents.header.scopeDialog.projectRow(renamedProjectName)
  ).toHaveCount(0);
});

test("Organization selection limits projects and direct URLs restore their Organization", async ({
  app, authenticatedPage: page, scopeHierarchy, testData,
}) => {
  const otherOrganization = await testData.createOrganization(
    testData.buildNamespacedName("Other Organization"), "Scope isolation", { trackForCleanup: true },
  );
  const otherProject = await testData.createProject(
    otherOrganization.id, testData.buildNamespacedName("Other Project"), "Scope isolation",
  );
  await page.goto(`/projects/${scopeHierarchy.project.id}`);
  await expect(app.agents.header.scopeLauncher()).toContainText(scopeHierarchy.project.name);
  await waitForRouteSettled(page);

  // Keep the route's hierarchy refresh pending until an Organization is chosen.
  let releaseHierarchy!: () => void;
  let hierarchyResponseReady = false;
  const hierarchyReleased = new Promise<void>(resolve => { releaseHierarchy = resolve; });
  await page.route("**/api/projects", async route => {
    const response = await route.fetch();
    hierarchyResponseReady = true;
    await hierarchyReleased;
    await route.fulfill({ response });
  }, { times: 1 });

  try {
    await page.getByTestId("sidebar-link-agents").click();
    await expect.poll(() => hierarchyResponseReady).toBe(true);
    await app.agents.header.openScopeDialog();
    await app.agents.header.scopeDialog.selectOrganization(otherOrganization.name);
    await expect(app.agents.header.scopeDialog.organizationRow(otherOrganization.name)).toHaveAttribute("aria-pressed", "true");
    await expect(app.agents.header.scopeDialog.projectRow(otherProject.name)).toBeVisible();
  } finally {
    releaseHierarchy();
  }
  await waitForRouteSettled(page);
  await expect(app.agents.header.scopeDialog.organizationRow(otherOrganization.name)).toHaveAttribute("aria-pressed", "true");
  await expect(app.agents.header.scopeDialog.projectRow(otherProject.name)).toBeVisible();
  await expect(app.agents.header.scopeDialog.projectRow(scopeHierarchy.project.name)).toHaveCount(0);
  await app.agents.header.scopeDialog.selectProject(otherProject.name);
  await app.skills.expectPathname(`/projects/${otherProject.id}/skills`);
  await expect(app.agents.header.scopeLauncher()).toContainText(otherProject.name);
  await page.reload();
  await expect(app.agents.header.scopeLauncher()).toContainText(otherProject.name);

  // A bookmarked project wins over the previously saved Organization.
  await page.goto(`/projects/${scopeHierarchy.project.id}`);
  await expect(app.agents.header.scopeLauncher()).toContainText(scopeHierarchy.project.name);
  await app.agents.header.openScopeDialog();
  await expect(app.agents.header.scopeDialog.organizationRow(scopeHierarchy.organization.name)).toHaveAttribute("aria-pressed", "true");
  await expect(app.agents.header.scopeDialog.projectRow(scopeHierarchy.project.name)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("selectedProjectId"))).toBe(scopeHierarchy.project.id);
});

test("Project deletion preserves its Organization and sibling resources", async ({
  authenticatedPage: page, scopeHierarchy, testData,
}) => {
  const sibling = await testData.createProject(scopeHierarchy.organization.id,
    testData.buildNamespacedName("Sibling Project"), "Deletion boundary");
  const siblingServer = await testData.createNamespacedMcpServer("sibling-server", { project_id: sibling.id });
  const removedServer = await testData.createNamespacedMcpServer("removed-server");
  const previewResponse = await page.request.get(`/api/organizations/${scopeHierarchy.organization.id}`);
  expect(previewResponse.status()).toBe(200);
  const preview = (await previewResponse.json()).deletePreview;
  expect(preview.impact.projects).toBe(2);
  expect(preview.impact.mcpServers).toBe(2);
  expect((await page.request.delete(`/api/projects/${scopeHierarchy.project.id}`)).status()).toBe(200);
  expect((await page.request.get(`/api/mcp-servers/${removedServer.id}?projectId=${scopeHierarchy.project.id}`)).status()).toBe(404);
  expect((await page.request.get(`/api/mcp-servers/${siblingServer.id}?projectId=${sibling.id}`)).status()).toBe(200);
  const projectsResponse = await page.request.get(`/api/projects?organizationId=${scopeHierarchy.organization.id}`);
  expect(projectsResponse.status()).toBe(200);
  expect((await projectsResponse.json()).projects.map((project: { id: string }) => project.id)).toEqual([sibling.id]);
  expect((await page.request.get(`/api/organizations/${scopeHierarchy.organization.id}`)).status()).toBe(200);
});

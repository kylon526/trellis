import { randomUUID } from "node:crypto";
import { test, expect } from "../../fixtures";

test.use({ scopeMode: "isolated" });

const sections = [
  ["playground", "Playground", "playground"],
  ["keys", "Keys", "keys"],
  ["skills", "Skills", "skills"],
  ["agents", "Agents", "agents"],
  ["mcp-servers", "MCP Servers", "mcpServers"],
  ["analytics", "Analytics", "analytics"],
] as const;

test("a bookmarked catalog restores the URL's project and Organization over the saved selection", async ({
  authenticatedPage: page, app, scopeHierarchy, testData,
}) => {
  const otherOrganization = await testData.createOrganization(
    testData.buildNamespacedName("Stored Organization"), "Saved scope", { trackForCleanup: true }
  );
  const otherProject = await testData.createProject(
    otherOrganization.id, testData.buildNamespacedName("Stored Project"), "Saved scope"
  );
  await page.goto(`/projects/${scopeHierarchy.project.id}/skills`);
  await expect(page.getByRole("heading", { name: "Skills", exact: true })).toBeVisible();
  await page.evaluate(({ organizationId, projectId }) => {
    localStorage.setItem("selectedOrganizationId", organizationId);
    localStorage.setItem("selectedProjectId", projectId);
  }, { organizationId: otherOrganization.id, projectId: otherProject.id });

  const wrongScopeRequests: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.searchParams.get("projectId") === otherProject.id ||
      url.pathname === `/api/projects/${otherProject.id}/analytics`) {
      wrongScopeRequests.push(request.url());
    }
  });

  await page.goto(`/projects/${scopeHierarchy.project.id}/skills`);
  await expect(page.getByRole("heading", { name: "Skills", exact: true })).toBeVisible();
  await expect(app.skills.header.scopeLauncher()).toContainText(scopeHierarchy.project.name);
  await app.skills.header.openScopeDialog();
  await expect(app.skills.header.scopeDialog.organizationRow(scopeHierarchy.organization.name)).toHaveAttribute("aria-pressed", "true");
  await expect(app.skills.header.scopeDialog.projectRow(scopeHierarchy.project.name)).toHaveAttribute("aria-pressed", "true");
  expect(wrongScopeRequests).toEqual([]);
});

test("all primary navigation links retain the URL's project", async ({
  authenticatedPage: page, scopeHierarchy,
}) => {
  await page.goto(`/projects/${scopeHierarchy.project.id}/skills`);
  await expect(page.getByRole("heading", { name: "Skills", exact: true })).toBeVisible();
  for (const [section, heading, navKey] of sections) {
    const href = `/projects/${scopeHierarchy.project.id}/${section}`;
    const link = page.getByTestId(`sidebar-link-${navKey}`);
    await expect(link).toHaveAttribute("href", href);
    await link.click();
    await expect(page).toHaveURL(new URL(href, page.url()).href);
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }
});

test("an editor bookmark loads its URL project instead of the saved project", async ({
  authenticatedPage: page, scopeHierarchy, testData,
}) => {
  const resource = await testData.createNamespacedAgent("editor-bookmark");
  const otherProject = await testData.createProject(
    scopeHierarchy.organization.id, testData.buildNamespacedName("Saved Editor Scope"), "Saved scope", { trackForCleanup: true }
  );
  await page.goto(`/projects/${scopeHierarchy.project.id}/skills`);
  await expect(page.getByRole("heading", { name: "Skills", exact: true })).toBeVisible();
  await page.evaluate(projectId => localStorage.setItem("selectedProjectId", projectId), otherProject.id);
  const wrongScopeRequests: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === `/api/agents/${resource.id}` &&
      url.searchParams.get("projectId") !== scopeHierarchy.project.id) {
      wrongScopeRequests.push(request.url());
    }
  });

  await page.goto(`/projects/${scopeHierarchy.project.id}/agents/${resource.id}`);
  await expect(page.getByRole("heading", { name: resource.name, exact: true })).toBeVisible();
  expect(wrongScopeRequests).toEqual([]);
});

test("an unavailable project URL does not fall back to another project's resources", async ({
  authenticatedPage: page, testData,
}) => {
  const skill = await testData.createNamespacedSkill("wrong-scope");
  const requests: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/api/skills") requests.push(request.url());
  });
  await page.goto(`/projects/${randomUUID()}/skills`);
  await expect(page.getByRole("alert", { name: "Project unavailable", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: skill.name, exact: true })).toHaveCount(0);
  expect(requests).toEqual([]);
});

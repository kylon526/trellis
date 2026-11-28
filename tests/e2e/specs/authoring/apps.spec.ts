import { test, expect } from "../../fixtures";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";

test.use({ scopeMode: "isolated" });

test("App creation is scoped, provisions a secret once, and composition writes reject stale and foreign releases atomically", async ({ authenticatedPage: page, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  const route = `/api/projects/${projectId}/apps`;
  await page.goto(`/projects/${projectId}/apps`);
  const origin = new URL(page.url()).origin;
  const database = await connectResourceReferenceDatabase();
  const skill = await testData.createNamespacedSkill("app-composition");
  try {
    const saved = await testData.getSkill(projectId, skill.id);
    const released = (await (await page.request.post(`/api/projects/${projectId}/skills/${skill.id}/releases`, { data: { expectedRevision: saved.draft_revision } })).json()).release;
    const created = await page.request.post(route, { headers: { Origin: origin }, data: { name: "Composition App", description: "Pinned releases" } });
    expect(created.status()).toBe(201);
    const { app, previewCredential } = await created.json();
    expect(previewCredential).toMatch(/^trl_/);
    expect(app.composition_json.entry_points).toEqual([]);
    const keys = await database.query("SELECT token_hash,kind,app_release_id FROM public.app_api_keys WHERE app_id=$1", [app.id]);
    expect(keys.rows).toHaveLength(1);
    expect(keys.rows[0]).toMatchObject({ kind: "preview", app_release_id: null });
    expect(keys.rows[0].token_hash).not.toContain(previewCredential);
    expect(await (await page.request.get(`${route}/${app.id}`)).text()).not.toContain(previewCredential);
    const composition = { entry_points: [{ id: "lookup", kind: "skill", release_id: released.id }] };
    const write = (revision: number, release = released.id) => page.request.patch(`${route}/${app.id}`, { headers: { Origin: origin }, data: {
      name: app.name, description: "Pinned releases", expectedRevision: revision,
      composition: { entry_points: [{ ...composition.entry_points[0], release_id: release }] },
    } });
    expect((await write(1)).status()).toBe(200);
    expect((await write(1)).status()).toBe(409);
    const foreignProject = await testData.createProject(scopeHierarchy.organization.id, testData.buildNamespacedName("foreign-app"), "", { trackForCleanup: true });
    const foreign = await page.request.patch(`/api/projects/${foreignProject.id}/apps/${app.id}`, { headers: { Origin: origin }, data: { name: "Foreign", expectedRevision: 2, composition } });
    expect(foreign.status()).toBe(404);
    expect((await write(2, "00000000-0000-4000-8000-000000000000")).status()).toBe(422);
    const after = (await (await page.request.get(`${route}/${app.id}`)).json()).app;
    expect(after.composition_revision).toBe(2);
    expect(after.composition_json).toEqual(composition);
    expect((await page.request.get(route, { headers: { Authorization: `Bearer ${previewCredential}` } })).status()).toBe(401);
    const listed = (await (await page.request.get(route)).json()).apps.find((item: { id: string }) => item.id === app.id);
    expect(listed.latest_release).toBeNull();
    await page.goto(`/projects/${projectId}/apps`);
    const row = page.getByRole("list", { name: "Apps", exact: true }).getByRole("link", { name: app.name, exact: true });
    await expect(row).toContainText("Not released");
    await expect(row).toContainText("1 entry point");
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/apps/${app.id}$`));
    await expect(page.getByRole("heading", { name: app.name, exact: true })).toBeVisible();
    await expect(page.getByRole("group", { name: "Entry point 1", exact: true })).toContainText("lookup");
    await expect(page.getByRole("combobox", { name: "Released resource" })).toHaveValue(`skill:${released.id}`);
  } finally {
    await database.query("DELETE FROM public.apps WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.skill_releases WHERE project_id=$1 AND skill_id=$2", [projectId, skill.id]);
    await database.end();
  }
});

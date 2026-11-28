import { randomUUID } from "node:crypto";
import { test, expect } from "../../fixtures";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";

test.use({ scopeMode: "isolated" });

test("anonymous preview access is App-scoped, revocation denies continuation, and a new credential can be created", async ({ authenticatedPage: page, playwright, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  await page.goto(`/projects/${projectId}/apps`);
  const origin = new URL(page.url()).origin;
  const headers = { Origin: origin };
  // An explicit empty state keeps the worker's signed-in session out of this client.
  const anonymous = await playwright.request.newContext({ baseURL: origin, storageState: { cookies: [], origins: [] } });
  const database = await connectResourceReferenceDatabase();
  const skill = await testData.createNamespacedSkill("preview-access");
  try {
    const saved = await testData.getSkill(projectId, skill.id);
    const released = (await (await page.request.post(`/api/projects/${projectId}/skills/${skill.id}/releases`, { data: { expectedRevision: saved.draft_revision } })).json()).release;
    const created = await page.request.post(`/api/projects/${projectId}/apps`, { headers, data: { name: "Preview App" } });
    const { app, previewCredential } = await created.json();
    const author = `/api/projects/${projectId}/apps/${app.id}`;
    const runtime = `/api/apps/${app.id}/preview/lookup/run`;
    const token = { Authorization: `Bearer ${previewCredential}` };
    expect((await anonymous.post(runtime, { headers: token, data: { threadId: randomUUID(), input: {} } })).status()).toBe(400);
    expect((await page.request.patch(author, { headers, data: { name: app.name, expectedRevision: 1,
      composition: { entry_points: [{ id: "lookup", kind: "skill", release_id: released.id }] } } })).status()).toBe(200);
    const threadId = randomUUID();
    expect((await anonymous.post(runtime, { headers: token, data: { threadId, input: {} } })).status()).toBe(200);
    expect((await anonymous.post(runtime, { data: { threadId, input: {} } })).status()).toBe(401);
    expect((await page.request.post(runtime, { headers: { ...headers, Authorization: "Bearer invalid" }, data: { threadId, input: {} } })).status()).toBe(401);
    const other = (await (await page.request.post(`/api/projects/${projectId}/apps`, { headers, data: { name: "Other App" } })).json()).app;
    expect((await anonymous.post(`/api/apps/${other.id}/preview/lookup/run`, { headers: token, data: { threadId, input: {} } })).status()).toBe(403);
    expect((await anonymous.post(`/api/apps/${app.id}/releases/${randomUUID()}/lookup/run`, { headers: token, data: { threadId, input: {} } })).status()).toBe(403);
    const metadata = await page.request.get(`${author}/keys`);
    const key = (await metadata.json()).keys[0];
    expect(await metadata.text()).not.toContain(previewCredential);
    expect(await metadata.text()).not.toContain("token_hash");
    // Keys are not replaced in place: revoke, then create a new preview credential.
    expect((await page.request.post(`${author}/keys/${key.id}/rotate`, { headers })).status()).toBe(404);
    expect((await page.request.delete(`${author}/keys/${key.id}`, { headers })).status()).toBe(200);
    expect((await anonymous.post(runtime, { headers: token, data: { threadId, input: {} } })).status()).toBe(401);
    const issued = await page.request.post(`${author}/keys`, { headers });
    expect(issued.status()).toBe(201);
    const replacement = await issued.json();
    expect(replacement.key.id).not.toBe(key.id);
    expect((await anonymous.post(runtime, { headers: { Authorization: `Bearer ${replacement.credential}` }, data: { threadId: randomUUID(), input: {} } })).status()).toBe(200);
    expect((await anonymous.get(`${author}/keys`, { headers: token })).status()).toBe(401);
    await page.goto(`/projects/${projectId}/apps/${app.id}`);
    await page.getByRole("tab", { name: "Preview", exact: true }).click();
    await expect(page.getByRole("group", { name: "Skill input" })).toContainText("trigger has no input fields");
    await page.getByRole("button", { name: "Run preview", exact: true }).click();
    await expect(page.getByLabel("Preview result")).toContainText('"status": "completed"');
  } finally {
    await anonymous.dispose();
    await database.query("DELETE FROM public.app_runtime_contexts WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.apps WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.skill_releases WHERE project_id=$1 AND skill_id=$2", [projectId, skill.id]);
    await database.end();
  }
});

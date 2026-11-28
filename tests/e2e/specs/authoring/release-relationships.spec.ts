import { test, expect } from "../../fixtures";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";

test.use({ scopeMode: "isolated" });

test("released consumers, published updates, and unpublished drafts stay distinct; adopting updates edits only working composition", async ({ authenticatedPage: page, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  await page.goto(`/projects/${projectId}/apps`);
  const headers = { Origin: new URL(page.url()).origin };
  const database = await connectResourceReferenceDatabase();
  const skill = await testData.createNamespacedSkill("version-visibility");
  const agent = await testData.createNamespacedAgent("released-consumer", { skills: [skill.id] });
  try {
    const saved = await testData.getSkill(projectId, skill.id);
    const releases = `/api/projects/${projectId}/skills/${skill.id}/releases`;
    const first = (await (await page.request.post(releases, { data: { expectedRevision: saved.draft_revision } })).json()).release;
    expect((await page.request.put(`/api/agents/${agent.id}?projectId=${projectId}`, { data: { skill_releases: [{ skill_id: skill.id, skill_release_id: first.id }] } })).status()).toBe(200);
    const agentWorking = await testData.getAgent(projectId, agent.id);
    const agentRelease = (await (await page.request.post(`/api/projects/${projectId}/agents/${agent.id}/releases`, { data: { expectedRevision: agentWorking.draft_revision } })).json()).release;
    const { app } = await (await page.request.post(`/api/projects/${projectId}/apps`, { headers, data: { name: "Dependency App" } })).json();
    const author = `/api/projects/${projectId}/apps/${app.id}`;
    const composition = { entry_points: [{ id: "lookup", kind: "skill", release_id: first.id }, { id: "assistant", kind: "agent", release_id: agentRelease.id }] };
    expect((await page.request.patch(author, { headers, data: { name: app.name, expectedRevision: 1, composition } })).status()).toBe(200);
    const v1 = (await (await page.request.post(`${author}/releases`, { headers, data: { expectedRevision: 2 } })).json()).release;
    expect((await page.request.put(`/api/skills/${skill.id}?projectId=${projectId}`, { data: { system_prompt: "Second saved source" } })).status()).toBe(200);
    const changed = await testData.getSkill(projectId, skill.id);
    const second = (await (await page.request.post(releases, { data: { expectedRevision: changed.draft_revision } })).json()).release;
    const relationshipsUrl = `/api/projects/${projectId}/releases/skill/${first.id}/relationships`;
    const relationships = await (await page.request.get(relationshipsUrl)).json();
    expect(relationships.selected).toMatchObject({ selectedVersion: 1, latestVersion: 2, latestReleaseId: second.id, hasUnpublishedDraft: false });
    expect(relationships.consumers).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: "agent", releaseId: agentRelease.id, version: 1 }),
      expect.objectContaining({ kind: "app", releaseId: v1.id, version: 1 }),
    ]));
    expect((await page.request.put(`/api/skills/${skill.id}?projectId=${projectId}`, { data: { system_prompt: "Unpublished third source" } })).status()).toBe(200);
    expect((await (await page.request.get(relationshipsUrl)).json()).selected.hasUnpublishedDraft).toBe(true);
    const entries = (await (await page.request.get(`${author}/dependencies`)).json()).entries;
    expect(entries.find((entry: { entryPointId: string }) => entry.entryPointId === "assistant").dependencies[0]).toMatchObject({ selectedVersion: 1, latestVersion: 2, hasUnpublishedDraft: true });
    const listedSkill = (await (await page.request.get(`/api/skills?projectId=${projectId}`)).json()).skills.find((item: { id: string }) => item.id === skill.id);
    expect(listedSkill.latest_release).toEqual({ version: 2, source_revision: changed.draft_revision });
    const listedAgent = (await (await page.request.get(`/api/agents?projectId=${projectId}`)).json()).agents.find((item: { id: string }) => item.id === agent.id);
    expect(listedAgent.latest_release).toEqual({ version: 1, source_revision: agentWorking.draft_revision });
    await page.goto(`/projects/${projectId}/skills`);
    const skillRow = page.getByRole("list", { name: "Skills", exact: true }).getByRole("link", { name: skill.name, exact: true });
    await expect(skillRow).toContainText("v2");
    await expect(skillRow).toContainText("Unreleased changes");
    await page.goto(`/projects/${projectId}/agents`);
    const agentRow = page.getByRole("list", { name: "Agents", exact: true }).getByRole("link", { name: agent.name, exact: true });
    await expect(agentRow).toContainText("v1");
    await expect(agentRow).not.toContainText("Unreleased changes");
    await page.goto(`/projects/${projectId}/apps/${app.id}`);
    const lookup = page.getByRole("group", { name: "Entry point 1" });
    await expect(lookup).toContainText("v2 available");
    await expect(page.getByRole("group", { name: "Entry point 2" })).not.toContainText("available");
    await lookup.getByRole("button", { name: "Update to v2", exact: true }).click();
    await expect(lookup).not.toContainText("v2 available");
    const beforeSave = (await (await page.request.get(author)).json()).app;
    expect(beforeSave.composition_json).toEqual(composition);
    await expect(page.getByRole("button", { name: "Save App", exact: true })).toBeEnabled();
    const saveResponse = page.waitForResponse(response => new URL(response.url()).pathname === author && response.request().method() === "PATCH");
    await page.getByRole("button", { name: "Save App", exact: true }).click();
    expect((await saveResponse).status()).toBe(200);
    await expect(page.getByRole("button", { name: "Save App", exact: true })).toBeDisabled();
    const afterSave = (await (await page.request.get(author)).json()).app;
    expect(afterSave.composition_json.entry_points[0].release_id).toBe(second.id);
    expect(afterSave.composition_json.entry_points[1].release_id).toBe(agentRelease.id);
    expect((await (await page.request.get(`${author}/releases/${v1.id}`)).json()).release).toEqual(v1);
    await page.goto(`/projects/${projectId}/skills/${skill.id}?view=releases&release=${first.id}`);
    const consumers = page.getByRole("region", { name: "Release relationships" });
    await expect(consumers).toContainText(agent.name);
    await expect(consumers).toContainText(app.name);
    const foreign = await testData.createProject(scopeHierarchy.organization.id, testData.buildNamespacedName("foreign-relationships"), "", { trackForCleanup: true });
    expect((await page.request.get(`/api/projects/${foreign.id}/releases/skill/${first.id}/relationships`)).status()).toBe(404);
  } finally {
    await database.query("DELETE FROM public.app_api_keys WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.app_releases WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.apps WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.agent_releases WHERE project_id=$1 AND agent_id=$2", [projectId, agent.id]);
    await database.query("UPDATE public.agents SET skill_releases='[]'::jsonb WHERE id=$1", [agent.id]);
    await database.query("DELETE FROM public.skill_releases WHERE project_id=$1 AND skill_id=$2", [projectId, skill.id]);
    await database.end();
  }
});

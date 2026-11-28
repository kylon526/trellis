import { test, expect } from "../../fixtures";
import { createDefaultModelConfig } from "@/src/features/authoring";
import type { AgentRelease, SkillRelease } from "@/src/features/authoring/releases";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";

test.use({ scopeMode: "isolated" });

test("Agent releases require explicit Skill versions and preserve old dependency/model chains", async ({ app, authenticatedPage: page, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  const skill = await testData.createNamespacedSkill("pinned-skill");
  const agent = await testData.createNamespacedAgent("pinned-agent", { skills: [skill.id] });
  const agentRoute = `/api/agents/${agent.id}?projectId=${projectId}`;
  const releasesRoute = `/api/projects/${projectId}/agents/${agent.id}/releases`;
  const skillsRoute = `/api/projects/${projectId}/skills/${skill.id}/releases`;
  const database = await connectResourceReferenceDatabase();
  try {
    const skillRevision = (await testData.getSkill(projectId, skill.id)).draft_revision;
    const firstResponse = await page.request.post(skillsRoute, { data: { expectedRevision: skillRevision } });
    expect(firstResponse.status()).toBe(201);
    const firstSkill: SkillRelease = (await firstResponse.json()).release;
    const secondResponse = await page.request.post(skillsRoute, { data: { expectedRevision: skillRevision } });
    expect(secondResponse.status()).toBe(201);
    const secondSkill: SkillRelease = (await secondResponse.json()).release;
    let working = await testData.getAgent(projectId, agent.id);
    const unpinned = await page.request.post(releasesRoute, { data: { expectedRevision: working.draft_revision } });
    expect(unpinned.status()).toBe(422);
    expect((await (await page.request.get(releasesRoute)).json()).releases).toEqual([]);
    // Authors must choose; opening the selector never silently picks newest.
    await app.agentDetails.goto(agent.id);
    const selector = page.getByLabel(`Release for ${skill.name}`, { exact: true });
    await expect(selector).toBeEnabled();
    await expect(selector).toHaveValue("");
    await selector.selectOption(firstSkill.id);
    await app.agentDetails.editor.saveButton().click();
    await expect.poll(async () => (await testData.getAgent(projectId, agent.id)).skill_releases)
      .toEqual([{ skill_id: skill.id, skill_release_id: firstSkill.id }]);
    const model = createDefaultModelConfig({ model_name: "gpt-6.1-sol", reasoning_effort: "xhigh" });
    expect((await page.request.put(agentRoute, { data: { model, system_prompt: "Original Agent instructions" } })).ok()).toBe(true);
    working = await testData.getAgent(projectId, agent.id);
    const created = await page.request.post(releasesRoute, { data: { expectedRevision: working.draft_revision, changelog: "Pinned v1" } });
    expect(created.status()).toBe(201);
    const firstAgent: AgentRelease = (await created.json()).release;
    expect(firstAgent.version).toBe(1);
    expect(firstAgent.snapshot_json.skill_bindings).toEqual([{ skill_id: skill.id, skill_release_id: firstSkill.id, ordinal: 0 }]);
    expect(firstAgent.snapshot_json.model_profiles.default.config).toEqual(model);
    expect(firstAgent.snapshot_json.model_profiles.default.system_prompt).toContain("Original Agent instructions");
    expect(firstAgent.snapshot_json.final_response.system_prompt).toContain("Original Agent instructions");
    expect((await page.request.put(agentRoute, { data: {
      model: createDefaultModelConfig(), system_prompt: "New draft instructions",
      skill_releases: [{ skill_id: skill.id, skill_release_id: secondSkill.id }],
    } })).ok()).toBe(true);
    const next = await testData.getAgent(projectId, agent.id);
    const stale = await page.request.post(releasesRoute, { data: { expectedRevision: working.draft_revision } });
    expect(stale.status()).toBe(409);
    const published = await page.request.post(releasesRoute, { data: { expectedRevision: next.draft_revision } });
    expect(published.status()).toBe(201);
    const secondAgent: AgentRelease = (await published.json()).release;
    expect(secondAgent.version).toBe(2);
    expect(secondAgent.snapshot_json.skill_bindings[0].skill_release_id).toBe(secondSkill.id);
    expect((await (await page.request.get(`${releasesRoute}/${firstAgent.id}`)).json()).release).toEqual(firstAgent);
    await expect(database.query("UPDATE public.agent_releases SET release_notes = 'changed' WHERE id = $1", [firstAgent.id])).rejects.toMatchObject({ code: "P2004" });
    await expect(database.query("DELETE FROM public.skill_releases WHERE id = $1", [firstSkill.id])).rejects.toMatchObject({ code: "23503" });
    expect((await page.request.delete(agentRoute)).status()).toBe(409);
    expect((await page.request.delete(`/api/projects/${projectId}`)).status()).toBe(409);
    expect((await testData.getAgent(projectId, agent.id)).name).toBe(agent.name);
    const protectedRef = await database.query("SELECT skill_release_id FROM public.agent_release_skills WHERE agent_release_id = $1", [firstAgent.id]);
    expect(protectedRef.rows).toEqual([{ skill_release_id: firstSkill.id }]);
    await expect(database.query("SELECT public.create_agent_release($1,$2,$3,$4,$5,$6,$7,$8)", [projectId, agent.id,
      firstAgent.created_by, working.draft_revision, firstAgent.snapshot_json, firstAgent.content_hash, "", ""]))
      .rejects.toMatchObject({ code: "P2005" });
    const concurrent = await Promise.all([1, 2].map(() => page.request.post(releasesRoute, { data: { expectedRevision: next.draft_revision } })));
    expect(concurrent.map(response => response.status())).toEqual([201, 201]);
    expect((await Promise.all(concurrent.map(async response => (await response.json()).release.version))).sort()).toEqual([3, 4]);
  } finally {
    await database.query("DELETE FROM public.agent_releases WHERE project_id = $1 AND agent_id = $2", [projectId, agent.id]);
    await database.query("UPDATE public.agents SET skill_releases = '[]'::jsonb WHERE id = $1 AND project_id = $2", [agent.id, projectId]);
    await database.query("DELETE FROM public.skill_releases WHERE project_id = $1 AND skill_id = $2", [projectId, skill.id]);
    await database.end();
  }
});

test("wrong-Project or wrong-Skill release bindings fail atomically and preserve the saved Agent", async ({ authenticatedPage: page, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  const foreignProject = await testData.createProject(scopeHierarchy.organization.id, testData.buildNamespacedName("foreign-release-project"), "", { trackForCleanup: true });
  const local = await testData.createNamespacedSkill("local-binding");
  const foreign = await testData.createNamespacedSkill("foreign-binding", {}, { projectId: foreignProject.id });
  const agent = await testData.createNamespacedAgent("binding-scope", { skills: [local.id] });
  const database = await connectResourceReferenceDatabase();
  try {
    const foreignSaved = await testData.getSkill(foreignProject.id, foreign.id);
    const created = await page.request.post(`/api/projects/${foreignProject.id}/skills/${foreign.id}/releases`, { data: { expectedRevision: foreignSaved.draft_revision } });
    expect(created.status()).toBe(201);
    const released: SkillRelease = (await created.json()).release;
    const before = await testData.getAgent(projectId, agent.id);
    const invalid = await page.request.put(`/api/agents/${agent.id}?projectId=${projectId}`, { data: {
      description: "Must not persist", skill_releases: [{ skill_id: local.id, skill_release_id: released.id }],
    } });
    expect(invalid.status()).toBe(400);
    expect(await testData.getAgent(projectId, agent.id)).toEqual(before);
    const detail = await page.request.get(`/api/projects/${projectId}/skills/${local.id}/releases/${released.id}`);
    expect(detail.status()).toBe(404);
  } finally {
    await database.query("DELETE FROM public.skill_releases WHERE project_id = $1 AND skill_id = $2", [foreignProject.id, foreign.id]);
    await database.end();
  }
});

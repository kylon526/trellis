import { test, expect } from "../../fixtures";
import { createDefaultModelConfig } from "@/src/features/authoring";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";
import type { SkillRelease } from "@/src/features/authoring/releases";

test.use({ scopeMode: "isolated" });

test("Skill release APIs preserve V1, allocate concurrent versions, and reject stale or mutable releases", async ({ authenticatedPage: page, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  const skill = await testData.createNamespacedSkill("release", { model: createDefaultModelConfig({ model_name: "gpt-6.1-terra", reasoning_effort: "high" }) });
  const route = `/api/projects/${projectId}/skills/${skill.id}/releases`;
  const saved = await testData.getSkill(projectId, skill.id);
  const database = await connectResourceReferenceDatabase();
  try {
    const created = await page.request.post(route, { data: { expectedRevision: saved.draft_revision, changelog: "First", releaseNotes: "Reviewed" } });
    expect(created.status()).toBe(201);
    const first: SkillRelease = (await created.json()).release;
    expect(first.version).toBe(1);
    expect(first.source_revision).toBe(saved.draft_revision);
    expect(first.changelog).toBe("First");
    expect(first.execution_manifest_json.effective_models.skill.modelName).toBe("gpt-6.1-terra");
    const update = await page.request.put(`/api/skills/${skill.id}?projectId=${projectId}`, { data: {
      system_prompt: "A later draft", model: createDefaultModelConfig({ model_name: "gpt-6-luna" }),
    } });
    expect(update.ok()).toBe(true);
    const changed = await testData.getSkill(projectId, skill.id);
    expect(changed.draft_revision).toBe(Number(saved.draft_revision) + 1);
    const stale = await page.request.post(route, { data: { expectedRevision: saved.draft_revision } });
    expect(stale.status()).toBe(409);
    expect((await stale.json()).error.code).toBe("SOURCE_REVISION_CHANGED");
    const persisted = (await (await page.request.get(`${route}/${first.id}`)).json()).release;
    expect(persisted).toEqual(first);
    const concurrent = await Promise.all([1, 2].map(() => page.request.post(route, { data: { expectedRevision: changed.draft_revision } })));
    expect(concurrent.map(response => response.status())).toEqual([201, 201]);
    const versions = await Promise.all(concurrent.map(async response => (await response.json()).release.version));
    expect(versions.sort()).toEqual([2, 3]);
    expect((await (await page.request.get(route)).json()).releases.map((release: SkillRelease) => release.version)).toEqual([3, 2, 1]);
    expect((await page.request.patch(`${route}/${first.id}`, { data: { release_notes: "patched" } })).status()).toBe(405);
    await expect(database.query("UPDATE public.skill_releases SET release_notes = 'patched' WHERE id = $1", [first.id])).rejects.toMatchObject({ code: "P2004" });
    // The transaction must recheck revisions, independently of API preflight.
    await expect(database.query("SELECT public.create_skill_release($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [
      projectId, skill.id, first.created_by, saved.draft_revision, first.source_json,
      first.execution_manifest_json, first.content_hash, [], "", "",
    ])).rejects.toMatchObject({ code: "P2005" });
    expect((await page.request.delete(`/api/skills/${skill.id}?projectId=${projectId}`)).status()).toBe(409);
    const grants = await database.query(`SELECT has_table_privilege('authenticated','public.skill_releases','INSERT') AS can_forge,
      has_function_privilege('authenticated','public.create_skill_release(uuid,uuid,uuid,bigint,jsonb,jsonb,text,uuid[],text,text)','EXECUTE') AS can_publish_unvalidated`);
    expect(grants.rows[0]).toEqual({ can_forge: false, can_publish_unvalidated: false });
  } finally {
    await database.query("DELETE FROM public.skill_releases WHERE project_id = $1 AND skill_id = $2", [projectId, skill.id]);
    await database.end();
  }
});

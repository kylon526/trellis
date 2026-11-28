import { randomUUID } from "node:crypto";
import { test, expect } from "../../fixtures";
import { snapshotHash } from "@/src/features/authoring/releases";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";

test.use({ scopeMode: "isolated" });

test("App execution pins releases, binds preview conversations to composition revisions, and keeps production independent", async ({ authenticatedPage: page, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  await page.goto(`/projects/${projectId}/apps`);
  const headers = { Origin: new URL(page.url()).origin };
  const database = await connectResourceReferenceDatabase();
  const skill = await testData.createNamespacedSkill("app-frozen-runtime");
  try {
    const skillRoute = `/api/projects/${projectId}/skills/${skill.id}/releases`;
    const saved = await testData.getSkill(projectId, skill.id);
    const release = (await (await page.request.post(skillRoute, { data: { expectedRevision: saved.draft_revision } })).json()).release;
    const second = (await (await page.request.post(skillRoute, { data: { expectedRevision: saved.draft_revision } })).json()).release;
    const app = (await (await page.request.post(`/api/projects/${projectId}/apps`, { headers, data: { name: "Frozen App" } })).json()).app;
    const authorRoute = `/api/projects/${projectId}/apps/${app.id}`;
    const empty = await page.request.post(`/api/apps/${app.id}/preview/lookup/run`, { headers, data: { threadId: randomUUID(), input: {} } });
    expect(empty.status()).toBe(400);
    expect((await empty.json()).error.code).toBe("APP_EMPTY");
    const points = [{ id: "lookup", kind: "skill", release_id: release.id }];
    expect((await page.request.patch(authorRoute, { headers, data: { name: app.name, expectedRevision: 1, composition: { entry_points: points } } })).status()).toBe(200);
    // Runtime fixture: publication API is delivered separately in JES-1160.
    const manifest = { schema_version: 1, project_id: projectId, app_id: app.id, source_composition_revision: 2,
      entry_points: points, dependencies: { agent_release_ids: [], skill_release_ids: [release.id], connection_ids: [] } };
    const published = (await database.query(`INSERT INTO public.app_releases(project_id,app_id,version,source_composition_revision,manifest_schema_version,manifest_json,content_hash,created_by)
      VALUES($1,$2,1,2,1,$3,$4,$5) RETURNING id`, [projectId, app.id, manifest, snapshotHash(manifest), release.created_by])).rows[0];
    await database.query("INSERT INTO public.app_release_skills VALUES($1,$2,$3)", [projectId, published.id, release.id]);
    const previewThread = randomUUID(), productionThread = randomUUID();
    const previewUrl = `/api/apps/${app.id}/preview/lookup/run`;
    const productionUrl = `/api/apps/${app.id}/releases/${published.id}/lookup/run`;
    const invoke = (url: string, threadId: string) => page.request.post(url, { headers, data: { threadId, input: {} } });
    expect((await invoke(previewUrl, previewThread)).status()).toBe(200);
    const production = await invoke(productionUrl, productionThread);
    expect(production.status()).toBe(200);
    expect(await production.json()).toMatchObject({ status: "completed", target: { appReleaseId: published.id, resourceReleaseId: release.id }, result: {} });
    expect((await page.request.put(`/api/skills/${skill.id}?projectId=${projectId}`, { data: { system_prompt: "Changed working draft" } })).status()).toBe(200);
    expect((await page.request.patch(authorRoute, { headers, data: { name: app.name, expectedRevision: 2, composition: { entry_points: points.map(point => ({ ...point, release_id: second.id })) } } })).status()).toBe(200);
    const stale = await invoke(previewUrl, previewThread);
    expect(stale.status()).toBe(409);
    expect((await stale.json()).error.code).toBe("PREVIEW_COMPOSITION_CHANGED");
    const current = await invoke(previewUrl, randomUUID());
    expect((await current.json()).target.resourceReleaseId).toBe(second.id);
    const pinned = await invoke(productionUrl, productionThread);
    expect((await pinned.json()).target.resourceReleaseId).toBe(release.id);
    // A version names the same release as its ID, so the pinned conversation continues.
    const byVersion = await invoke(`/api/apps/${app.id}/releases/v1/lookup/run`, productionThread);
    expect((await byVersion.json()).target).toMatchObject({ appReleaseId: published.id, version: 1, resourceReleaseId: release.id });
    expect((await invoke(`/api/apps/${app.id}/releases/v2/lookup/run`, randomUUID())).status()).toBe(404);
    expect((await invoke(`/api/apps/${app.id}/releases/${published.id}/absent/run`, randomUUID())).status()).toBe(404);
    expect((await invoke(productionUrl, previewThread)).status()).toBe(409);
    expect((await page.request.post(productionUrl, { headers, data: { threadId: randomUUID(), input: {}, config: saved } })).status()).toBe(400);
    const threadId = randomUUID();
    const claimArgs = [release.created_by, `user:${release.created_by}`, projectId, app.id, published.id, release.id, snapshotHash(manifest), threadId];
    const claim = (run: string | null = null, interrupt: string | null = null) => database.query(`SELECT public.claim_app_run($1,$2,NULL,NULL,$3,$4,$5,2,'lookup','skill',$6,'default',$7,$8,$9,$10) AS value`, [...claimArgs, run, interrupt]);
    const context = (await claim()).rows[0].value;
    await expect(claim()).rejects.toMatchObject({ code: "P2011" });
    const interruptId = randomUUID();
    await database.query("UPDATE public.app_runtime_contexts SET active_run_id=NULL,pending_run_id=$2,pending_interrupt_id=$3,pending_interrupt=$4 WHERE id=$1",
      [context.id, context.runId, interruptId, { skillId: skill.id, skillName: skill.name, skillThreadId: context.threadId, node: "approval" }]);
    await expect(claim(context.runId, randomUUID())).rejects.toMatchObject({ code: "P2012" });
    expect((await claim(context.runId, interruptId)).rows[0].value.interrupt.node).toBe("approval");
    await database.query("UPDATE public.app_runtime_contexts SET active_run_id=NULL WHERE id=$1", [context.id]);
    await expect(claim(context.runId, interruptId)).rejects.toMatchObject({ code: "P2012" });
  } finally {
    await database.query("DELETE FROM public.app_runtime_contexts WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.app_releases WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.apps WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.skill_releases WHERE project_id=$1 AND skill_id=$2", [projectId, skill.id]);
    await database.end();
  }
});

import { randomUUID } from "node:crypto";
import { test, expect } from "../../fixtures";
import { DEFAULT_SKILL_CONFIG } from "@/src/features/authoring";
import type { SkillRelease } from "@/src/features/authoring/releases";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";

test.use({ scopeMode: "isolated" });

test("exact-release invocation ignores draft edits and rejects target changes and configuration injection", async ({ authenticatedPage: page, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  const skill = await testData.createNamespacedSkill("frozen-run", { orchestration: structuredClone(DEFAULT_SKILL_CONFIG.orchestration) });
  const base = `/api/projects/${projectId}/skills/${skill.id}/releases`;
  const database = await connectResourceReferenceDatabase();
  try {
    const saved = await testData.getSkill(projectId, skill.id);
    const created = await page.request.post(base, { data: { expectedRevision: saved.draft_revision } });
    const first: SkillRelease = (await created.json()).release;
    const second: SkillRelease = (await (await page.request.post(base, { data: { expectedRevision: saved.draft_revision } })).json()).release;
    expect((await page.request.put(`/api/skills/${skill.id}?projectId=${projectId}`, { data: { system_prompt: "Changed draft instructions" } })).ok()).toBe(true);
    const threadId = randomUUID();
    const origin = new URL(created.url()).origin;
    const run = await page.request.post(`${base}/${first.id}/run`, { headers: { Origin: origin }, data: { threadId, input: {} } });
    expect(run.status()).toBe(200);
    const events = (await run.text()).split("\n\n").filter(line => line.startsWith("data: ")).map(line => JSON.parse(line.slice(6)));
    expect(events.find(event => event.type === "error")).toBeUndefined();
    expect(events.find(event => event.type === "final")).toMatchObject({ result: {}, target: { mode: "release", releaseId: first.id, version: 1 } });
    const changed = await page.request.post(`${base}/${second.id}/run`, { headers: { Origin: origin }, data: { threadId, input: {} } });
    expect(changed.status()).toBe(409);
    expect((await changed.json()).error.code).toBe("RUNTIME_TARGET_MISMATCH");
    expect((await page.request.post(`${base}/${first.id}/run`, { headers: { Origin: origin }, data: { threadId: randomUUID(), input: {}, config: saved } })).status()).toBe(400);
    const foreignProject = await testData.createProject(scopeHierarchy.organization.id, testData.buildNamespacedName("wrong-runtime-project"), "", { trackForCleanup: true });
    expect((await page.request.post(`/api/projects/${foreignProject.id}/skills/${skill.id}/releases/${first.id}/run`, { headers: { Origin: origin }, data: { threadId, input: {} } })).status()).toBe(404);
  } finally {
    await database.query("DELETE FROM public.runtime_contexts WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.skill_releases WHERE project_id=$1 AND skill_id=$2", [projectId, skill.id]);
    await database.end();
  }
});

test("runtime claims serialize execution and consume only server-recorded interrupts for the bound principal and target", async ({ authenticatedPage: page, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  const skill = await testData.createNamespacedSkill("resume-binding");
  const database = await connectResourceReferenceDatabase();
  try {
    const saved = await testData.getSkill(projectId, skill.id);
    const base = `/api/projects/${projectId}/skills/${skill.id}/releases`;
    const released: SkillRelease = (await (await page.request.post(base, { data: { expectedRevision: saved.draft_revision } })).json()).release;
    const thread = randomUUID();
    const claim = (profile = "default", run: string | null = null, interrupt: string | null = null, actor = released.created_by) =>
      database.query("SELECT public.claim_resource_release_run($1,$2,$3,'skill',$4,$5,$6,$7,$8) AS context", [actor, projectId, thread, released.id, profile, released.content_hash, run, interrupt]);
    const first = (await claim()).rows[0].context;
    await expect(claim()).rejects.toMatchObject({ code: "P2011" });
    const interruptId = randomUUID();
    await database.query("UPDATE public.runtime_contexts SET active_run_id=NULL,pending_run_id=$2,pending_interrupt_id=$3,pending_interrupt=$4 WHERE id=$1", [first.id, first.runId, interruptId,
      { skillId: skill.id, skillName: skill.name, skillThreadId: first.threadId, node: "approval" }]);
    await expect(claim("fast", first.runId, interruptId)).rejects.toMatchObject({ code: "P2010" });
    await expect(claim("default", first.runId, randomUUID())).rejects.toMatchObject({ code: "P2012" });
    await expect(claim("default", first.runId, interruptId, randomUUID())).rejects.toMatchObject({ code: "P0002" });
    await expect(claim()).rejects.toMatchObject({ code: "P2012" });
    const resumed = (await claim("default", first.runId, interruptId)).rows[0].context;
    expect(resumed.threadId).toBe(first.threadId);
    expect(resumed.interrupt.skillId).toBe(skill.id);
    await database.query("UPDATE public.runtime_contexts SET active_run_id=NULL WHERE id=$1", [first.id]);
    await expect(claim("default", first.runId, interruptId)).rejects.toMatchObject({ code: "P2012" });
    const grants = await database.query("SELECT has_table_privilege('authenticated','public.runtime_contexts','SELECT') AS can_read, has_function_privilege('authenticated','public.claim_resource_release_run(uuid,uuid,text,text,uuid,text,text,uuid,uuid)','EXECUTE') AS can_claim");
    expect(grants.rows[0]).toEqual({ can_read: false, can_claim: false });
  } finally {
    await database.query("DELETE FROM public.runtime_contexts WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.skill_releases WHERE project_id=$1 AND skill_id=$2", [projectId, skill.id]);
    await database.end();
  }
});

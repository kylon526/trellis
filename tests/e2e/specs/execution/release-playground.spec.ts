import { test, expect } from "../../fixtures";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";
import type { AgentRelease, SkillRelease } from "@/src/features/authoring";

test.use({ scopeMode: "isolated" });

for (const kind of ["skill", "agent"] as const) {
  test(`Playground selects exact ${kind} versions, sends safe resumes, and resets the conversation`, async ({ authenticatedPage: page, app, testData, scopeHierarchy }) => {
    const projectId = scopeHierarchy.project.id;
    const resource = kind === "skill" ? await testData.createNamespacedSkill("version-playground") : await testData.createNamespacedAgent("version-playground", { skills: [] });
    const saved = kind === "skill" ? await testData.getSkill(projectId, resource.id) : await testData.getAgent(projectId, resource.id);
    const base = `/api/projects/${projectId}/${kind === "skill" ? "skills" : "agents"}/${resource.id}/releases`;
    const database = await connectResourceReferenceDatabase();
    try {
      const first: SkillRelease | AgentRelease = (await (await page.request.post(base, { data: { expectedRevision: saved.draft_revision } })).json()).release;
      const second: SkillRelease | AgentRelease = (await (await page.request.post(base, { data: { expectedRevision: saved.draft_revision } })).json()).release;
      const submissions: Array<Record<string, unknown>> = [];
      const runId = "77777777-7777-4777-8777-777777777777", interruptId = "88888888-8888-4888-8888-888888888888";
      await page.route(`**${base}/${first.id}/run`, async route => {
        const body = route.request().postDataJSON(); submissions.push(body);
        const event = body.resume ? kind === "skill" ? { type: "final", result: { approved: true } } : { type: "final", message: "Approved frozen Agent" }
          : kind === "skill" ? { type: "interrupt", node: "approval", nodeLabel: "Approval", runId, interruptId }
            : { type: "skill_interrupt", runId, interruptId, interrupt: { skillId: resource.id, skillName: "Pinned Skill", skillThreadId: "server-only-checkpoint", node: "approval" } };
        await route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify(event)}\n\n` });
      });
      await page.goto(`/projects/${projectId}/playground?kind=${kind}&id=${resource.id}&release=${first.id}`);
      await expect(page.getByRole("status", { name: "Test configuration" })).toContainText("Testing released v1");
      const playground = kind === "skill" ? app.skillDetails.playground : app.agentDetails.playground;
      // The default Skill trigger has no fields, so its run sends an empty input object.
      const firstMessage = kind === "skill" ? "{}" : "Run frozen version";
      if (kind === "skill") await app.skillDetails.playground.runButton().click();
      else {
        await playground.inputField().fill(firstMessage);
        await playground.sendButton().click();
      }
      await expect(playground.inputField()).toBeEnabled();
      await playground.inputField().fill("approved");
      await playground.sendButton().click();
      await expect.poll(() => submissions.length).toBe(2);
      expect(submissions[0]).not.toHaveProperty("config");
      expect(submissions[0]).toMatchObject({ input: kind === "skill" ? {} : firstMessage });
      expect(submissions[1]).toMatchObject({ threadId: submissions[0].threadId, resume: { runId, interruptId, data: "approved" } });
      expect(submissions[1]).not.toHaveProperty("input");
      expect(submissions[1]).not.toHaveProperty("resume_skill_interrupt");
      await page.getByRole("combobox", { name: "Version to test" }).selectOption(second.id);
      await expect(page.getByRole("status", { name: "Test configuration" })).toContainText("Testing released v2");
      await expect(page.getByText(firstMessage, { exact: true })).toHaveCount(0);
      await page.getByRole("combobox", { name: "Version to test" }).selectOption("working");
      await expect(page.getByRole("status", { name: "Test configuration" })).toContainText("Testing saved configuration");
    } finally {
      await database.query(`DELETE FROM public.${kind === "skill" ? "skill_releases" : "agent_releases"} WHERE project_id=$1`, [projectId]);
      await database.end();
    }
  });
}

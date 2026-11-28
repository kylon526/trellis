import { test, expect } from "../../fixtures";
import { DEFAULT_SKILL_CONFIG, type TriggerManifestNode } from "@/src/features/authoring";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";

test.use({ scopeMode: "isolated" });

test("App preview builds structured input for Skill entry points from the pinned release's trigger", async ({ authenticatedPage: page, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  await page.goto(`/projects/${projectId}/apps`);
  const headers = { Origin: new URL(page.url()).origin };
  const orchestration = structuredClone(DEFAULT_SKILL_CONFIG.orchestration)!;
  const trigger = orchestration.nodes.find((node): node is TriggerManifestNode => node.type === "trigger")!;
  trigger.data.expected_payload = { customer_name: "string", order_count: "number" };
  trigger.data.initialization_mapping = { customer_name: "customer_name", order_count: "order_count" };
  const skill = await testData.createNamespacedSkill("app-preview-input", { orchestration });
  const database = await connectResourceReferenceDatabase();
  try {
    const saved = await testData.getSkill(projectId, skill.id);
    const release = (await (await page.request.post(`/api/projects/${projectId}/skills/${skill.id}/releases`, { data: { expectedRevision: saved.draft_revision } })).json()).release;
    const app = (await (await page.request.post(`/api/projects/${projectId}/apps`, { headers, data: { name: "Structured Preview App" } })).json()).app;
    expect((await page.request.patch(`/api/projects/${projectId}/apps/${app.id}`, { headers, data: { name: app.name, expectedRevision: 1,
      composition: { entry_points: [{ id: "lookup", kind: "skill", release_id: release.id }] } } })).status()).toBe(200);

    const submissions: Array<Record<string, unknown>> = [];
    await page.route(`**/api/apps/${app.id}/preview/lookup/run`, async route => {
      submissions.push(route.request().postDataJSON());
      await route.fulfill({ json: { status: "completed", runId: "77777777-7777-4777-8777-777777777777", result: {} } });
    });
    await page.goto(`/projects/${projectId}/apps/${app.id}`);
    await page.getByRole("tab", { name: "Preview", exact: true }).click();
    const form = page.getByRole("group", { name: "Skill input" });
    const name = form.getByLabel("customer_name", { exact: true });
    const count = form.getByLabel("order_count", { exact: true });
    await expect(name).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Preview input" })).toHaveCount(0);

    await page.getByRole("button", { name: "Run preview", exact: true }).click();
    await expect(name).toHaveAttribute("aria-invalid", "true");
    await expect(name).toHaveAccessibleDescription(/Enter a value\./);
    await expect(count).toHaveAccessibleDescription(/Enter a number\./);
    // Focus moves to the first invalid field as displayed (saved fields keep jsonb key order).
    await expect(form.locator("[aria-invalid=true]").first()).toBeFocused();
    expect(submissions).toHaveLength(0);

    await name.fill("Avery");
    await count.fill("3");
    await page.getByRole("button", { name: "Run preview", exact: true }).click();
    await expect(page.getByLabel("Preview result")).toContainText('"status": "completed"');
    expect(submissions).toHaveLength(1);
    expect(submissions[0].input).toEqual({ customer_name: "Avery", order_count: 3 });
  } finally {
    await database.query("DELETE FROM public.apps WHERE project_id=$1", [projectId]);
    await database.query("DELETE FROM public.skill_releases WHERE project_id=$1 AND skill_id=$2", [projectId, skill.id]);
    await database.end();
  }
});

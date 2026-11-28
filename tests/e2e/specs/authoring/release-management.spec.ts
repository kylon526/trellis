import { test, expect } from "../../fixtures";
import { createDefaultModelConfig } from "@/src/features/authoring";
import type { SkillRelease } from "@/src/features/authoring/releases";
import { fakeReleaseNoteDrafts } from "../../support/releaseDrafts";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";

test.use({ scopeMode: "isolated" });
// Release composers draft notes as soon as they open; keep these tests off the drafting model.
test.beforeEach(async ({ authenticatedPage: page }) => { await fakeReleaseNoteDrafts(page); });

test("Selecting a Skill release shows its frozen graph and configuration and restores the working draft", async ({ authenticatedPage: page, app, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  const skill = await testData.createNamespacedSkill("release-context", {
    description: "Released description",
    model: createDefaultModelConfig({ model_name: "gpt-6-luna", reasoning_effort: "low" }),
  });
  const route = `/api/projects/${projectId}/skills/${skill.id}/releases`;
  const editor = app.skillDetails.editor;
  const database = await connectResourceReferenceDatabase();
  try {
    const saved = await testData.getSkill(projectId, skill.id);
    const created = await page.request.post(route, { data: { expectedRevision: saved.draft_revision, changelog: "Frozen baseline" } });
    expect(created.status()).toBe(201);
    const first: SkillRelease = (await created.json()).release;
    expect((await page.request.put(`/api/skills/${skill.id}?projectId=${projectId}`, { data: {
      description: "Later saved description", model: createDefaultModelConfig({ model_name: "gpt-6.1-terra", reasoning_effort: "high" }),
    } })).ok()).toBe(true);
    const workingBefore = await testData.getSkill(projectId, skill.id);

    await app.skillDetails.goto(skill.id);
    await editor.configurationTab().click();
    await expect(editor.descriptionField()).toHaveValue("Later saved description");
    await editor.descriptionField().fill("Unsaved draft description");
    await expect(editor.saveState()).toHaveText("Unsaved changes");

    await editor.versionButton().focus();
    await page.keyboard.press("ArrowDown");
    await expect(editor.versionMenu()).toBeVisible();
    await expect(editor.versionOption(/^Working copy/)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(editor.versionMenu()).toBeHidden();
    await expect(editor.versionButton()).toBeFocused();
    await editor.versionButton().click();
    await editor.versionOption(/^v1 · Frozen baseline/).click();

    await expect(editor.configurationTab()).toHaveAttribute("aria-selected", "true");
    await expect(editor.readOnlyBanner()).toContainText("v1 configuration is frozen and read-only");
    await expect(editor.readOnlyBanner()).toContainText(first.id);
    const frozen = editor.configurationPanel();
    await expect(frozen.getByLabel("Skill Description", { exact: true })).toHaveValue("Released description");
    await expect(frozen.getByLabel("Skill Description", { exact: true })).not.toBeEditable();
    await expect(frozen.getByLabel("Model", { exact: true })).toHaveValue("gpt-6-luna");
    await expect(frozen.getByLabel("Reasoning level", { exact: true })).toHaveValue("low");
    await expect(editor.saveChangesButton()).toBeHidden();
    await expect(editor.testSkillButton()).toBeHidden();
    await expect(editor.testReleaseLink()).toHaveText("Test v1");
    const testHref = new URL(await editor.testReleaseLink().getAttribute("href") ?? "", page.url());
    expect(Object.fromEntries(testHref.searchParams)).toEqual({ kind: "skill", id: skill.id, release: first.id, editor: skill.id });

    await editor.graphTab().click();
    await expect(editor.readOnlyBanner()).toContainText("v1 graph is frozen and read-only");
    await expect(editor.releaseCanvas()).toBeVisible();
    await expect(editor.canvas()).toBeHidden();

    await editor.backToWorkingCopyButton().click();
    await expect(editor.versionButton()).toHaveAccessibleName("Version: working copy");
    await expect(editor.canvas()).toBeVisible();
    await editor.configurationTab().click();
    await expect(editor.descriptionField()).toHaveValue("Unsaved draft description");
    await expect(editor.descriptionField()).toBeEditable();
    await expect(editor.saveState()).toHaveText("Unsaved changes");
    expect(await testData.getSkill(projectId, skill.id)).toEqual(workingBefore);
  } finally {
    await database.query("DELETE FROM public.skill_releases WHERE project_id=$1 AND skill_id=$2", [projectId, skill.id]);
    await database.end();
  }
});

test("Skill release creation requires saving the working copy and freezes the saved revision", async ({ authenticatedPage: page, app, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  const skill = await testData.createNamespacedSkill("release-save-first", { description: "Saved description" });
  const editor = app.skillDetails.editor;
  const database = await connectResourceReferenceDatabase();
  try {
    await app.skillDetails.goto(skill.id);
    await editor.configurationTab().click();
    await editor.descriptionField().fill("Description saved before release");
    await editor.releasesTab().click();
    const composer = editor.releaseComposer();
    const create = composer.getByRole("button", { name: "Create v1", exact: true });
    await expect(create).toBeDisabled();
    expect((await testData.getSkill(projectId, skill.id)).description).toBe("Saved description");
    await composer.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(create).toBeEnabled();
    const saved = await testData.getSkill(projectId, skill.id);
    expect(saved.description).toBe("Description saved before release");
    await composer.getByLabel("Changelog summary", { exact: true }).fill("Saved first");
    await create.click();
    await expect(page.getByRole("article", { name: "Release v1" })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Release history" }).getByRole("button", { name: /^v1(?!\d)/ }))
      .toContainText(`rev ${saved.draft_revision}`);
    await expect(editor.versionButton()).toHaveAccessibleName("Version: v1, read-only");
    const stored = await database.query("SELECT source_revision, source_json->>'description' AS description FROM public.skill_releases WHERE project_id=$1 AND skill_id=$2",
      [projectId, skill.id]);
    expect(stored.rows).toEqual([{ source_revision: String(saved.draft_revision), description: "Description saved before release" }]);
  } finally {
    await database.query("DELETE FROM public.skill_releases WHERE project_id=$1 AND skill_id=$2", [projectId, skill.id]);
    await database.end();
  }
});

test("Agent release views create releases, show frozen configuration, and preserve the working draft", async ({ authenticatedPage: page, app, testData, scopeHierarchy }) => {
  const projectId = scopeHierarchy.project.id;
  const agent = await testData.createNamespacedAgent("agent-release-views", { skills: [], system_prompt: "Original behavior" });
  const editor = app.agentDetails.editor;
  const database = await connectResourceReferenceDatabase();
  try {
    await app.agentDetails.goto(agent.id);
    await editor.releasesTab().click();
    await expect(editor.releasesTab()).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("No releases yet.", { exact: true })).toBeVisible();
    await expect(editor.createReleaseButton()).toBeHidden();
    const composer = editor.releaseComposer();
    await expect(composer).toBeVisible();
    await composer.getByLabel("Changelog summary", { exact: true }).fill("Agent v1");
    await composer.getByRole("button", { name: "Create v1", exact: true }).click();
    const release = page.getByRole("article", { name: "Release v1" });
    await expect(release.getByText("Original behavior", { exact: true })).toBeVisible();
    await expect(release.getByText("default profile", { exact: true })).toBeVisible();
    await expect(editor.versionButton()).toHaveAccessibleName("Version: v1, read-only");
    const [created] = (await database.query("SELECT id FROM public.agent_releases WHERE project_id=$1 AND agent_id=$2", [projectId, agent.id])).rows;

    await editor.configurationTab().click();
    await expect(editor.readOnlyBanner()).toContainText("v1 configuration is frozen and read-only");
    const frozen = page.getByRole("form", { name: "Configuration v1 (read-only)" });
    await expect(frozen.getByLabel("Behavior Prompt", { exact: true })).toHaveValue("Original behavior");
    await expect(frozen.getByLabel("Behavior Prompt", { exact: true })).not.toBeEditable();
    await expect(editor.saveButton()).toBeHidden();
    await expect(editor.testButton()).toBeHidden();
    const testHref = new URL(await editor.testReleaseLink().getAttribute("href") ?? "", page.url());
    expect(Object.fromEntries(testHref.searchParams)).toEqual({ kind: "agent", id: agent.id, release: created.id, editor: agent.id });

    await editor.backToWorkingCopyButton().click();
    await expect(editor.versionButton()).toHaveAccessibleName("Version: working copy");
    await editor.systemPromptField().fill("Unsaved behavior");
    await expect(editor.saveState()).toHaveText("Unsaved changes");
    await editor.releasesTab().click();
    await expect(composer.getByRole("button", { name: "Create v2", exact: true })).toBeDisabled();
    await expect(composer.getByText(/Save your working changes before creating a release/)).toBeVisible();
    await editor.releaseHistory().getByRole("button", { name: /^v1/ }).click();
    await expect(release.getByText("Original behavior", { exact: true })).toBeVisible();
    await editor.versionButton().click();
    await editor.versionOption(/^Working copy/).click();
    await editor.configurationTab().click();
    await expect(editor.systemPromptField()).toHaveValue("Unsaved behavior");
    expect((await testData.getAgent(projectId, agent.id)).system_prompt).toBe("Original behavior");
  } finally {
    await database.query("DELETE FROM public.agent_releases WHERE project_id=$1 AND agent_id=$2", [projectId, agent.id]);
    await database.end();
  }
});

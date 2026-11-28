import { test, expect } from "../../fixtures";
import { createConnectedSkillOrchestration } from "../../support/testData";
import type { SkillEditorPanel } from "../../pom/components/SkillEditorPanel";

test.use({ scopeMode: "isolated" });

function disconnectedGraph() {
  const graph = createConnectedSkillOrchestration();
  graph.edges = [];
  return graph;
}

async function connectResponse(editor: SkillEditorPanel) {
  await editor.canvasNodeById("trigger").getByLabel("Execution output", { exact: true })
    .dragTo(editor.canvasNodeById("response").getByLabel("Execution input", { exact: true }));
  await expect(editor.canvas().getByRole("button", {
    name: "Execution connection Trigger to Response", exact: true,
  })).toHaveCount(1);
}

test("unsaved graph changes can be canceled, then saved before sidebar navigation", async ({
  app, authenticatedPage: page, scopeHierarchy, testData,
}) => {
  const skill = await testData.createNamespacedSkill("guarded-graph", { orchestration: disconnectedGraph() });
  // A Skill used by an Agent saves without asking for confirmation.
  await testData.createNamespacedAgent("consumer-agent", { skills: [skill.id] });
  await app.skillDetails.goto(skill.id);
  const { editor, unsavedChangesDialog } = app.skillDetails;
  await connectResponse(editor);
  await app.skillDetails.sidebar.skillsLink().click();
  await unsavedChangesDialog.expectVisible();
  await unsavedChangesDialog.cancelButton().click();
  await app.skillDetails.expectPathname(`/projects/${scopeHierarchy.project.id}/skills/${skill.id}`);
  expect((await testData.getSkill(scopeHierarchy.project.id, skill.id)).orchestration?.edges).toEqual([]);

  await app.skillDetails.sidebar.agentsLink().click();
  await unsavedChangesDialog.expectVisible();
  await unsavedChangesDialog.saveButton().click();
  await app.agents.expectPathname(`/projects/${scopeHierarchy.project.id}/agents`);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect((await testData.getSkill(scopeHierarchy.project.id, skill.id)).orchestration?.edges)
    .toEqual([expect.objectContaining({ source: "trigger", target: "response" })]);
  await app.skillDetails.goto(skill.id);
  await app.skillDetails.sidebar.skillsLink().click();
  await app.skills.expectPathname(`/projects/${scopeHierarchy.project.id}/skills`);
  await expect(unsavedChangesDialog.root).toBeHidden();
});

test("browser navigation and reload preserve the graph draft until explicitly discarded", async ({
  app, authenticatedPage: page, scopeHierarchy, testData,
}) => {
  const skill = await testData.createNamespacedSkill("restored-graph", { orchestration: disconnectedGraph() });
  await app.skills.goto();
  await app.skills.editButton(skill.name).click();
  const { editor, unsavedChangesDialog } = app.skillDetails;
  await connectResponse(editor);
  await page.evaluate(() => window.history.back());
  await unsavedChangesDialog.expectVisible();
  await unsavedChangesDialog.cancelButton().click();
  await app.skillDetails.expectPathname(`/projects/${scopeHierarchy.project.id}/skills/${skill.id}`);

  const unload = page.waitForEvent("dialog").then(async dialog => {
    expect(dialog.type()).toBe("beforeunload");
    await dialog.accept();
  });
  await Promise.all([page.reload(), unload]);
  await expect(editor.canvas().getByRole("button", {
    name: "Execution connection Trigger to Response", exact: true,
  })).toHaveCount(1);
  await app.skillDetails.sidebar.skillsLink().click();
  await unsavedChangesDialog.discardButton().click();
  await app.skills.expectPathname(`/projects/${scopeHierarchy.project.id}/skills`);
  await app.skills.editButton(skill.name).click();
  await expect(editor.heading()).toHaveText(skill.name);
  await expect(editor.canvas().getByRole("button", {
    name: "Execution connection Trigger to Response", exact: true,
  })).toHaveCount(0);
  expect((await testData.getSkill(scopeHierarchy.project.id, skill.id)).orchestration?.edges).toEqual([]);
});

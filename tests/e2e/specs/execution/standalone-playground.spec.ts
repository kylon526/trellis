import { test, expect } from "../../fixtures";
import type { AgentConfig, SkillConfig } from "@/src/features/authoring";

test.use({ scopeMode: "isolated" });

test("project Playground selects saved resources and clears conversations when selection changes", async ({
  authenticatedPage: page, app, scopeHierarchy, testData,
}) => {
  const skill = await testData.createNamespacedSkill("saved-playground-skill");
  const agent = await testData.createNamespacedAgent("saved-playground-agent", { skills: [skill.id] });
  const otherProject = await testData.createProject(scopeHierarchy.organization.id,
    testData.buildNamespacedName("Other Playground"), "Selection scope", { trackForCleanup: true });
  const foreign = await testData.createNamespacedSkill("foreign-playground", {}, { projectId: otherProject.id });
  const submissions: AgentConfig[] = [];
  await page.route("**/api/agents/simulate", async route => {
    submissions.push(route.request().postDataJSON().config as AgentConfig);
    await route.fulfill({ contentType: "text/event-stream", body: 'data: {"type":"final","message":"Saved Agent result"}\n\n' });
  });
  await page.goto(`/projects/${scopeHierarchy.project.id}/playground`);
  const list = page.getByRole("region", { name: "Playground resources", exact: true });
  await expect(list.getByRole("link", { name: `Test ${skill.name}`, exact: true })).toHaveCount(1);
  await expect(list.getByRole("link", { name: `Test ${agent.name}`, exact: true })).toHaveCount(1);
  await expect(list.getByRole("link", { name: `Test ${foreign.name}`, exact: true })).toHaveCount(0);
  await page.getByRole("searchbox", { name: "Search resources" }).fill("saved-playground");
  await page.getByRole("combobox", { name: "Resource type" }).selectOption("agent");
  await list.getByRole("link", { name: `Test ${agent.name}`, exact: true }).click();
  await expect(page.getByRole("status", { name: "Test configuration" })).toContainText("Testing saved configuration");
  await app.agentDetails.playground.inputField().fill("Run saved Agent");
  await app.agentDetails.playground.sendButton().click();
  await expect(app.agentDetails.playground.history()).toContainText("Saved Agent result");
  expect(submissions[0]).toMatchObject({ ...await testData.getAgent(scopeHierarchy.project.id, agent.id) });
  await page.getByRole("button", { name: "Back to resources", exact: true }).click();
  await expect(page.getByRole("searchbox", { name: "Search resources" })).toHaveValue("saved-playground");
  await expect(page.getByRole("combobox", { name: "Resource type" })).toHaveValue("agent");
  await expect(list.getByRole("link", { name: `Test ${skill.name}`, exact: true })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Resource type" }).selectOption("all");
  await list.getByRole("link", { name: `Test ${skill.name}`, exact: true }).click();
  await expect(app.skillDetails.playground.root).toBeVisible();
  await expect(page.getByRole("status", { name: "Test configuration" })).toContainText(skill.name);
  await page.getByRole("button", { name: "Back to resources", exact: true }).click();
  await list.getByRole("link", { name: `Test ${agent.name}`, exact: true }).click();
  await expect(app.agentDetails.playground.root).toBeVisible();
  await expect(app.agentDetails.playground.history()).not.toContainText("Saved Agent result");
  await page.getByRole("button", { name: "Back to resources", exact: true }).click();
  await expect(list).toBeVisible();
});

test("Skill draft testing leaves saved configuration intact and returns to its local draft", async ({
  authenticatedPage: page, app, scopeHierarchy, testData,
}) => {
  const skill = await testData.createNamespacedSkill("draft-playground-skill");
  const saved = await testData.getSkill(scopeHierarchy.project.id, skill.id);
  const description = "Unsaved Skill description for testing";
  const submissions: SkillConfig[] = [];
  await page.route("**/api/skills/simulate", async route => {
    submissions.push(route.request().postDataJSON().config as SkillConfig);
    await route.fulfill({ contentType: "text/event-stream", body: 'data: {"type":"final","result":{"extracted_data":{"result":"Draft result"}}}\n\n' });
  });
  await app.skillDetails.goto(skill.id);
  await app.skillDetails.editor.configurationTab().click();
  await app.skillDetails.editor.descriptionField().fill(description);
  await app.skillDetails.editor.graphTab().click();
  await app.skillDetails.editor.testSkillButton().click();
  await expect(page.getByRole("status", { name: "Test configuration" })).toContainText("Testing editor draft");
  await app.skillDetails.playground.runButton().click();
  await expect(app.skillDetails.playground.chatPanel()).toContainText("Draft result");
  expect(submissions[0]).toMatchObject({ id: skill.id, description });
  expect(await testData.getSkill(scopeHierarchy.project.id, skill.id)).toEqual(saved);
  await app.skillDetails.playground.closeButton().click();
  await app.skillDetails.editor.configurationTab().click();
  await expect(app.skillDetails.editor.descriptionField()).toHaveValue(description);
  await app.skillDetails.editor.graphTab().click();
  await app.skillDetails.editor.testSkillButton().click();
  await expect(app.skillDetails.playground.root).toBeVisible();
  await page.reload();
  await expect(page.getByRole("alert", { name: "Playground error", exact: true })).toContainText("editor draft is no longer available");
  await expect(app.skillDetails.playground.root).toHaveCount(0);
  await page.getByRole("button", { name: "Return to editor", exact: true }).click();
  await app.skillDetails.editor.configurationTab().click();
  await expect(app.skillDetails.editor.descriptionField()).toHaveValue(description);
});

import { test, expect } from "../../fixtures";

test.use({ scopeMode: "isolated" });

test("Agent navigation can save unsaved changes", async ({ app, scopeHierarchy, testData }) => {
  const agent = await testData.createNamespacedAgent("unsaved-save", { system_prompt: "Saved instructions" });
  await app.agentDetails.goto(agent.id);
  await app.agentDetails.editor.systemPromptField().fill("Changed instructions");
  await app.agentDetails.sidebar.openSkills();
  await app.agentDetails.unsavedChangesDialog.expectVisible();
  await app.agentDetails.unsavedChangesDialog.saveButton().click();
  await app.skills.expectPathname(`/projects/${scopeHierarchy.project.id}/skills`);
  expect((await testData.getAgent(scopeHierarchy.project.id, agent.id)).system_prompt).toBe("Changed instructions");
});

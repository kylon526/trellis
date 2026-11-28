import { test, expect } from "../../fixtures";

test.use({ scopeMode: "isolated" });

test("Agent deletion preserves shared Skills and other Agents", async ({
  app, scopeHierarchy, testData,
}) => {
  const skill = await testData.createNamespacedSkill("referenced-agent-skill");
  const agent = await testData.createNamespacedAgent("referenced-agent", { skills: [skill.id] });
  const otherAgent = await testData.createNamespacedAgent("retained-agent", { skills: [skill.id] });
  const savedOtherAgent = await testData.getAgent(scopeHierarchy.project.id, otherAgent.id);
  await app.agents.goto();
  await app.agents.deleteButton(agent.name).click();
  await app.confirmationDialog.confirmButton().click();
  await expect(app.confirmationDialog.root).toBeHidden();
  await expect(app.agents.agentCard(agent.name)).toHaveCount(0);
  await expect(app.agents.agentCard(otherAgent.name)).toBeVisible();
  expect((await testData.listAgents(scopeHierarchy.project.id)).map(candidate => candidate.id)).toEqual([otherAgent.id]);
  expect(await testData.getAgent(scopeHierarchy.project.id, otherAgent.id)).toEqual(savedOtherAgent);
  expect((await testData.getSkill(scopeHierarchy.project.id, skill.id)).id).toBe(skill.id);
});

test("Agents navigation supports create, open, save, and delete", async ({
  app, scopeHierarchy, testData,
}) => {
  const name = testData.buildNamespacedName("catalog-create");
  const renamed = testData.buildNamespacedName("catalog-edited");
  const description = "An Agent managed from the standalone catalog.";
  await app.skills.goto();
  // Let the legacy /skills redirect finish before starting sidebar navigation.
  await app.skills.expectPathname(`/projects/${scopeHierarchy.project.id}/skills`);
  await expect(app.skills.sidebar.agentsLink()).toHaveAttribute(
    "href", `/projects/${scopeHierarchy.project.id}/agents`
  );
  await app.skills.sidebar.agentsLink().click();
  await app.agents.expectPathname(`/projects/${scopeHierarchy.project.id}/agents`);
  await expect(app.agents.emptyState()).toBeVisible();
  await app.agents.createButton().click();
  await expect(app.agents.identityDialog.submitButton()).toBeDisabled();
  await app.agents.identityDialog.fill(name, description);
  await app.agents.identityDialog.submitButton().click();
  await expect(app.agents.identityDialog.root).toBeHidden();
  await expect(app.agents.agentCard(name)).toContainText(description);

  const created = (await testData.listAgents(scopeHierarchy.project.id)).find(agent => agent.name === name);
  expect(created).toBeDefined();
  if (!created) throw new Error("Agent was not created in the selected project.");
  expect(await testData.getAgent(scopeHierarchy.project.id, created.id)).toMatchObject({
    name, description, project_id: scopeHierarchy.project.id, skills: [],
  });
  await app.agents.openLink(name).click();
  await app.agentDetails.expectPathname(`/projects/${scopeHierarchy.project.id}/agents/${created.id}`);
  await expect(app.agentDetails.editor.heading()).toHaveText(name);
  await expect(app.agentDetails.editor.descriptionField()).toHaveValue(description);

  await app.agentDetails.editor.nameField().fill(renamed);
  await app.agentDetails.backButton().click();
  await app.agentDetails.unsavedChangesDialog.expectVisible();
  await app.agentDetails.unsavedChangesDialog.saveButton().click();
  await app.agents.expectPathname(`/projects/${scopeHierarchy.project.id}/agents`);
  await expect(app.agents.agentCard(renamed)).toBeVisible();
  expect((await testData.getAgent(scopeHierarchy.project.id, created.id)).name).toBe(renamed);

  await app.agents.deleteButton(renamed).click();
  await expect(app.confirmationDialog.root).toContainText(renamed);
  await app.confirmationDialog.cancelButton().click();
  await expect(app.agents.agentCard(renamed)).toBeVisible();
  await app.agents.deleteButton(renamed).click();
  await app.confirmationDialog.confirmButton().click();
  await expect(app.confirmationDialog.root).toBeHidden();
  await expect(app.agents.emptyState()).toBeVisible();
  expect(await testData.listAgents(scopeHierarchy.project.id)).toEqual([]);
});

test("switching projects opens Skills and keeps Agent resources scoped", async ({
  app, authenticatedPage, scopeHierarchy, testData,
}) => {
  const currentAgent = await testData.createNamespacedAgent("current-project");
  const otherProject = await testData.createProject(
    scopeHierarchy.organization.id,
    testData.buildNamespacedName("agents-other-project"),
    "Agent catalog scope coverage.",
    { trackForCleanup: true }
  );
  const otherAgent = await testData.createNamespacedAgent("other-project", {}, { projectId: otherProject.id });
  const incorrectScopeRequests: string[] = [];
  authenticatedPage.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname === `/api/agents/${otherAgent.id}` &&
      url.searchParams.get("projectId") !== otherProject.id) {
      incorrectScopeRequests.push(request.url());
    }
  });

  await app.agents.goto();
  await expect(app.agents.agentCard(currentAgent.name)).toBeVisible();
  await expect(app.agents.agentCard(otherAgent.name)).toHaveCount(0);
  await app.agents.header.openScopeDialog();
  await app.agents.header.scopeDialog.selectProject(otherProject.name);
  await app.skills.expectPathname(`/projects/${otherProject.id}/skills`);
  await expect(app.skills.heading()).toBeVisible();
  await app.skills.sidebar.agentsLink().click();
  await app.agents.expectPathname(`/projects/${otherProject.id}/agents`);
  await expect(app.agents.agentCard(otherAgent.name)).toBeVisible();
  await expect(app.agents.agentCard(currentAgent.name)).toHaveCount(0);
  await app.agents.openLink(otherAgent.name).click();
  await app.agentDetails.expectPathname(`/projects/${otherProject.id}/agents/${otherAgent.id}`);
  await expect(app.agentDetails.editor.heading()).toHaveText(otherAgent.name);

  await app.agentDetails.header.openScopeDialog();
  await app.agentDetails.header.scopeDialog.selectProject(scopeHierarchy.project.name);
  await app.skills.expectPathname(`/projects/${scopeHierarchy.project.id}/skills`);
  await expect(app.skills.heading()).toBeVisible();
  await app.skills.sidebar.agentsLink().click();
  await app.agents.expectPathname(`/projects/${scopeHierarchy.project.id}/agents`);
  await expect(app.agents.agentCard(currentAgent.name)).toBeVisible();
  await expect(app.agents.agentCard(otherAgent.name)).toHaveCount(0);
  expect(incorrectScopeRequests).toEqual([]);
});

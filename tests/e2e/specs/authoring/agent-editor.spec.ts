import { test, expect } from "../../fixtures";

test.use({ scopeMode: "isolated" });

test("standalone Agent editor searches project Skills and saves the live selection", async ({
  app, authenticatedPage, scopeHierarchy, testData,
}) => {
  const first = await testData.createNamespacedSkill("original-selection");
  const second = await testData.createNamespacedSkill("new-selection", { description: "Processes quarterly invoices." });
  const otherProject = await testData.createProject(scopeHierarchy.organization.id,
    testData.buildNamespacedName("other-project"), "Skill picker scope coverage.", { trackForCleanup: true });
  const foreign = await testData.createNamespacedSkill("foreign-skill", {}, { projectId: otherProject.id });
  const agent = await testData.createNamespacedAgent("skill-picker", { skills: [first.id] });
  const renamed = testData.buildNamespacedName("skill-picker-renamed");
  const description = "Handles invoice requests.";
  const prompt = "Use the selected Skill to process invoices and report the result.";

  await app.agentDetails.goto(agent.id);
  const editor = app.agentDetails.editor;
  await expect(editor.heading()).toHaveText(agent.name);
  await expect(editor.skillOption(first.name)).toBeChecked();
  await expect(editor.skillOption(foreign.name)).toHaveCount(0);

  await editor.skillSearch().fill("QUARTERLY INVOICES");
  await expect(editor.skillOption(first.name)).toHaveCount(0);
  await editor.skillOption(second.name).check();
  await editor.skillSearch().fill("no matching skill");
  await expect(editor.removeSkillButton(second.name)).toBeVisible();
  await editor.removeSkillButton(first.name).click();
  await editor.skillSearch().fill(second.name.toUpperCase());
  await expect(editor.skillOption(second.name)).toBeChecked();

  await editor.nameField().fill(renamed);
  await editor.descriptionField().fill(description);
  await editor.systemPromptField().fill(prompt);
  await expect(editor.heading()).toHaveText(renamed);
  expect((await testData.getAgent(scopeHierarchy.project.id, agent.id)).skills).toEqual([first.id]);
  await editor.saveButton().click();
  await expect.poll(async () => {
    const response = await authenticatedPage.request.get(`/api/agents/${agent.id}?projectId=${scopeHierarchy.project.id}`);
    const saved = (await response.json()).agent;
    return { id: saved.id, name: saved.name, description: saved.description, system_prompt: saved.system_prompt, skills: saved.skills };
  }).toEqual({ id: agent.id, name: renamed, description, system_prompt: prompt, skills: [second.id] });

  await expect(editor.saveButton()).toBeEnabled();
  await authenticatedPage.reload();
  await expect(editor.heading()).toHaveText(renamed);
  await expect(editor.skillOption(second.name)).toBeChecked();
  await expect(editor.skillOption(first.name)).not.toBeChecked();
  await editor.skillOption(second.name).uncheck();
  await editor.saveButton().click();
  await expect.poll(async () => (await testData.getAgent(scopeHierarchy.project.id, agent.id)).skills).toEqual([]);
  expect((await testData.listSkills(scopeHierarchy.project.id)).map(skill => skill.id).sort())
    .toEqual([first.id, second.id].sort());
});

test("Agent save rejects foreign or malformed Skill IDs without changing live configuration", async ({
  authenticatedPage, scopeHierarchy, testData,
}) => {
  const project = await testData.createProject(scopeHierarchy.organization.id,
    testData.buildNamespacedName("foreign-skills"), "Skill validation coverage.", { trackForCleanup: true });
  const foreign = await testData.createNamespacedSkill("foreign-selection", {}, { projectId: project.id });
  const own = await testData.createNamespacedSkill("valid-selection");
  const agent = await testData.createNamespacedAgent("validation", { skills: [own.id] });
  const endpoint = `/api/agents/${agent.id}?projectId=${scopeHierarchy.project.id}`;
  for (const skills of [[foreign.id], ["not-a-skill-id"], "not-an-array"]) {
    const response = await authenticatedPage.request.put(endpoint, { data: { name: "Should not save", skills } });
    expect(response.status()).toBe(400);
    const saved = await testData.getAgent(scopeHierarchy.project.id, agent.id);
    expect({ name: saved.name, skills: saved.skills }).toEqual({ name: agent.name, skills: [own.id] });
  }
  const response = await authenticatedPage.request.put(endpoint, { data: { skills: [own.id, own.id] } });
  expect(response.ok()).toBeTruthy();
  expect((await testData.getAgent(scopeHierarchy.project.id, agent.id)).skills).toEqual([own.id]);
});

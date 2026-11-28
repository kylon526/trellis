import { test, expect } from "../../fixtures";
import { requiredInputGraph } from "../../support/requiredInputGraph";

test.use({ scopeMode: "isolated" });

test("skill create and update reject missing required inputs but allow disconnected drafts", async ({
  authenticatedPage, scopeHierarchy, testData,
}) => {
  const orchestration = requiredInputGraph("response");
  const skill = await testData.createNamespacedSkill("required-input-validation");
  const projectId = scopeHierarchy.project.id;
  const name = testData.buildNamespacedName("missing-required-input");
  const create = () => authenticatedPage.request.post("/api/skills", {
    data: { project_id: projectId, name, orchestration },
  });
  const update = () => authenticatedPage.request.put(`/api/skills/${skill.id}?projectId=${projectId}`, {
    data: { orchestration },
  });
  for (const send of [create, update]) {
    const response = await send();
    expect(response.status()).toBe(400);
    expect((await response.json()).error).toMatch(/Connect required inputs/);
  }
  expect((await testData.listSkills(projectId)).some(saved => saved.name === name)).toBe(false);
  expect((await testData.getSkill(projectId, skill.id)).orchestration).toEqual(skill.orchestration);

  // The same incomplete node is allowed as a disconnected draft.
  orchestration.edges = [];
  const disconnectedCreate = await create();
  expect(disconnectedCreate.status()).toBe(200);
  testData.trackSkillForCleanup(projectId, (await disconnectedCreate.json()).skill.id);
  expect((await update()).status()).toBe(200);
});

test("skills dashboard creates a namespaced skill through the UI", async ({
  app,
  scopeHierarchy,
  testData,
}) => {
  const skillName = testData.buildNamespacedName("dashboard-create");
  const description = "Created from the Playwright skills dashboard.";

  await app.skills.goto();
  await app.skills.expectPathname(`/projects/${scopeHierarchy.project.id}/skills`);
  await expect(app.skills.heading()).toBeVisible();

  await app.skills.createSkillButton().click();
  await expect(app.skillDetails.identityDialog.titleField()).toHaveValue("");
  await app.skillDetails.identityDialog.fill(skillName, description);
  await app.skillDetails.identityDialog.submitButton().click();

  await expect(app.skills.skillCard(skillName)).toBeVisible();
  await expect(app.skills.skillCard(skillName)).toContainText(description);

  await expect
    .poll(async () => {
      const skills = await testData.listSkills(scopeHierarchy.project.id);
      const createdSkill = skills.find((skill) => skill.name === skillName);
      if (!createdSkill) return null;

      const persistedSkill = await testData.getSkill(
        scopeHierarchy.project.id,
        createdSkill.id
      );
      return {
        nodeTypes: persistedSkill.orchestration?.nodes.map((node) => node.type),
        edges: persistedSkill.orchestration?.edges,
      };
    })
    .toEqual({ nodeTypes: ["trigger"], edges: [] });

  const createdSkill = (await testData.listSkills(scopeHierarchy.project.id))
    .find((skill) => skill.name === skillName)!;
  await app.skills.editButton(skillName).click();
  await app.skillDetails.expectPathname(`/projects/${scopeHierarchy.project.id}/skills/${createdSkill.id}`);
  await expect(app.skillDetails.editor.heading()).toHaveText(skillName);
  await app.skillDetails.sidebar.skillsLink().click();
  await app.skills.expectPathname(`/projects/${scopeHierarchy.project.id}/skills`);
  await expect(app.skills.skillCard(skillName)).toBeVisible();
});

test("skills dashboard blocks assigned Skill deletion until the Agent detaches it", async ({
  app,
  scopeHierarchy,
  testData,
}) => {
  const skill = await testData.createNamespacedSkill("dashboard-delete-assigned", {
    description: "Assigned Skill must be detached before deletion.",
  });
  const agent = await testData.createNamespacedAgent(
    "dashboard-delete-assigned-agent",
    {
      skills: [skill.id],
    }
  );

  await app.skills.goto();
  await expect(app.skills.skillCard(skill.name)).toBeVisible();

  await app.skills.deleteButton(skill.name).click();
  await app.skills.skillDeleteDialog.expectVisible();
  await app.skills.skillDeleteDialog.detailsToggleButton().click();
  await expect(app.skills.skillDeleteDialog.root).toContainText(agent.name);
  await app.skills.skillDeleteDialog.confirmField().fill(skill.name);
  await expect(app.skills.skillDeleteDialog.submitButton()).toBeDisabled();
  await expect(app.skills.skillDeleteDialog.root.getByRole("link", { name: agent.name, exact: true })).toHaveAttribute("href", `/projects/${scopeHierarchy.project.id}/agents/${agent.id}`);
  expect((await testData.getAgent(scopeHierarchy.project.id, agent.id)).skills).toEqual([skill.id]);
  await app.skills.skillDeleteDialog.root.getByRole("link", { name: agent.name, exact: true }).click();
  await app.agentDetails.editor.root.page().getByRole("button", { name: `Remove skill ${skill.name}`, exact: true }).click();
  await app.agentDetails.editor.saveButton().click();
  await expect.poll(async () => (await testData.getAgent(scopeHierarchy.project.id, agent.id)).skills).toEqual([]);
  await app.skills.goto();
  await app.skills.deleteButton(skill.name).click();
  await app.skills.skillDeleteDialog.confirmField().fill(skill.name);
  await expect(app.skills.skillDeleteDialog.submitButton()).toBeEnabled();
  await app.skills.skillDeleteDialog.submitButton().click();

  await expect(app.skills.skillCard(skill.name)).toBeHidden();

  await expect
    .poll(async () => {
      const savedAgent = await testData.getAgent(scopeHierarchy.project.id, agent.id);
      const skills = await testData.listSkills(scopeHierarchy.project.id);
      return {
        agentSkills: savedAgent.skills,
        skillExists: skills.some((candidate) => candidate.id === skill.id),
      };
    })
    .toEqual({
      agentSkills: [],
      skillExists: false,
    });
});

test("skills catalog opens the standalone editor and saves a namespaced skill", async ({
  app,
  scopeHierarchy,
  testData,
}) => {
  const skill = await testData.createNamespacedSkill("editor-save", {
    description: "Initial skill description.",
    system_prompt: "Initial system prompt.",
    model: {
      provider: "openai",
      model_name: "gpt-6-luna",
      reasoning_effort: "none",
      temperature: 0.7,
      max_tokens: 4096,
    },
  });
  await app.skills.goto();
  await expect(app.skills.editButton(skill.name)).toBeVisible();
  await app.skills.editButton(skill.name).click();
  await app.skillDetails.expectPathname(`/projects/${scopeHierarchy.project.id}/skills/${skill.id}`);
  await expect(app.skillDetails.editor.heading()).toHaveText(skill.name);

  await app.skillDetails.editor.configurationTab().click();
  await expect(app.skillDetails.editor.titleField()).toHaveValue(skill.name);
  await expect(app.skillDetails.editor.descriptionField()).toHaveValue(
    "Initial skill description."
  );
  await app.skillDetails.editor.advancedConfigurationButton().click();
  await expect(app.skillDetails.editor.modelField()).toHaveValue(
    "gpt-6-luna"
  );
  await expect(app.skillDetails.editor.reasoningLevelField()).toHaveValue(
    "none"
  );

  const updatedName = testData.buildNamespacedName("editor-renamed");
  const updatedDescription = "Updated skill description from Playwright.";

  await app.skillDetails.editor.titleField().fill("");
  await expect(app.skillDetails.editor.titleField()).toHaveAccessibleDescription("Add a title to save this Skill.");
  await expect(app.skillDetails.editor.saveChangesButton()).toBeDisabled();
  await app.skillDetails.editor.titleField().fill(updatedName);
  await expect(app.skillDetails.editor.titleField()).toHaveAccessibleDescription("");
  await expect(app.skillDetails.editor.heading()).toHaveText(updatedName);
  expect((await testData.getSkill(scopeHierarchy.project.id, skill.id)).name)
    .toBe(skill.name);
  await app.skillDetails.editor.descriptionField().fill(updatedDescription);
  await app.skillDetails.editor.reasoningLevelField().selectOption("max");
  await app.skillDetails.editor.saveChangesButton().click();

  await expect
    .poll(async () => {
      const saved = await testData.getSkill(scopeHierarchy.project.id, skill.id);
      return {
        name: saved.name,
        description: saved.description,
        system_prompt: saved.system_prompt,
        model: saved.model,
      };
    })
    .toEqual({
      name: updatedName,
      description: updatedDescription,
      system_prompt: "Initial system prompt.",
      model: {
        provider: "openai",
        model_name: "gpt-6-luna",
        reasoning_effort: "max",
        temperature: 0.7,
        max_tokens: 4096,
      },
    });
});

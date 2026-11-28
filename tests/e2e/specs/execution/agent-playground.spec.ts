import type { Page } from "@playwright/test";
import { test, expect } from "../../fixtures";
import { playwrightBaseURL } from "../../support/env";

test.use({ scopeMode: "isolated" });

type SimulationRequestBody = {
  config?: {
    id?: string;
    project_id?: string;
    name?: string;
    description?: string;
    system_prompt?: string;
    skills?: string[];
  };
  thread_id?: string;
  input?: string;
  resume_skill_interrupt?: unknown;
  visibility?: string;
};

function toSseBody(events: Array<Record<string, unknown>>) {
  return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
}

async function stubAgentSimulation(
  page: Page,
  events: Array<Record<string, unknown>>,
  onRequest: (body: SimulationRequestBody) => void
) {
  await page.route("**/api/agents/simulate", async (route) => {
    onRequest(JSON.parse(route.request().postData() || "{}"));
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: toSseBody(events),
    });
  });
}

test("testing uses unsaved Agent values and only Save Changes makes them live", async ({
  app,
  authenticatedPage,
  scopeHierarchy,
  testData,
}) => {
  const skill = await testData.createNamespacedSkill("agent-runtime-skill", {
    description: "Skill fixture for agent playground execution coverage.",
  });
  const originalSkill = await testData.createNamespacedSkill("saved-runtime-skill");
  const agent = await testData.createNamespacedAgent("agent-runtime", {
    description: "Agent fixture for playground execution coverage.",
    system_prompt: "Original live behavior.",
    skills: [originalSkill.id],
  });
  const savedBefore = await testData.getAgent(scopeHierarchy.project.id, agent.id);
  const draft = {
    id: agent.id,
    project_id: scopeHierarchy.project.id,
    name: testData.buildNamespacedName("unsaved-agent"),
    description: "Unsaved customer summary agent.",
    system_prompt: "Use the selected Skill to summarize the customer concisely.",
    skills: [skill.id],
    tags: [],
  };
  const writes: string[] = [];
  authenticatedPage.on("request", request => {
    if (new URL(request.url()).pathname === `/api/agents/${agent.id}` &&
      ["PUT", "PATCH", "POST"].includes(request.method())) writes.push(request.method());
  });

  const submissions: SimulationRequestBody[] = [];
  await stubAgentSimulation(
    authenticatedPage,
    [
      {
        type: "skill_start",
        skillName: skill.name,
        args: { request: "Summarize the customer" },
      },
      {
        type: "skill_end",
        skillName: skill.name,
        result: { customer_name: "Avery" },
      },
      {
        type: "final",
        message: "Agent completed the delegated task.",
        structuredResponse: { customer_name: "Avery" },
      },
    ],
    (body) => {
      submissions.push(body);
    }
  );

  await app.agentDetails.goto(agent.id);
  await expect(app.agentDetails.editor.heading()).toHaveText(agent.name);
  await app.agentDetails.editor.nameField().fill(draft.name);
  await app.agentDetails.editor.descriptionField().fill(draft.description);
  await app.agentDetails.editor.systemPromptField().fill(draft.system_prompt);
  await app.agentDetails.editor.skillOption(originalSkill.name).uncheck();
  await app.agentDetails.editor.skillOption(skill.name).check();

  await app.agentDetails.editor.testButton().click();
  await expect(app.agentDetails.playground.root).toBeVisible();
  await expect(authenticatedPage.getByRole("heading", { level: 1, name: "Playground", exact: true })).toBeVisible();
  await expect(authenticatedPage.getByRole("status", { name: "Test configuration" })).toContainText(draft.name);
  await expect(authenticatedPage.getByRole("status", { name: "Test configuration" })).toContainText("Testing editor draft");

  await app.agentDetails.playground.selectRunMode("debug");
  await app.agentDetails.playground.inputField().fill("Summarize the customer");
  await app.agentDetails.playground.sendButton().click();

  await expect(app.agentDetails.playground.history()).toContainText(
    "Agent completed the delegated task."
  );
  await expect(app.agentDetails.playground.history()).toContainText("Avery");

  expect(submissions).toHaveLength(1);
  expect(submissions[0].config).toEqual({ ...draft, model: null, skill_releases: [], draft_revision: 1 });
  expect(submissions[0].input).toBe("Summarize the customer");
  expect(submissions[0].visibility).toBe("debug");
  expect(writes).toEqual([]);
  expect(await testData.getAgent(scopeHierarchy.project.id, agent.id)).toEqual(savedBefore);

  await app.agentDetails.playground.closeButton().click();
  await expect(app.agentDetails.editor.systemPromptField()).toHaveValue(draft.system_prompt);
  await expect(app.agentDetails.editor.skillOption(skill.name)).toBeChecked();
  await app.agentDetails.editor.saveButton().click();
  await expect.poll(async () => {
    const response = await authenticatedPage.request.get(`/api/agents/${agent.id}?projectId=${scopeHierarchy.project.id}`);
    return (await response.json()).agent;
  }).toMatchObject(draft);
  expect(writes).toEqual(["PUT"]);
});

test("simulation rejects unavailable Skills and malformed configuration without updating the live Agent", async ({
  authenticatedPage, scopeHierarchy, testData,
}) => {
  const otherProject = await testData.createProject(scopeHierarchy.organization.id,
    testData.buildNamespacedName("simulation-other-project"), "Simulation scope coverage.", { trackForCleanup: true });
  const foreign = await testData.createNamespacedSkill("foreign-simulation-skill", {}, { projectId: otherProject.id });
  const own = await testData.createNamespacedSkill("saved-simulation-skill");
  const agent = await testData.createNamespacedAgent("simulation-validation", { skills: [own.id] });
  const savedBefore = await testData.getAgent(scopeHierarchy.project.id, agent.id);
  for (const invalid of [
    { skills: [foreign.id] },
    { skills: ["12345678-1234-1234-1234-123456789abc"] },
    { skills: ["invalid-id"] },
    { skills: "not-an-array" },
    { skills: null },
    { system_prompt: 123 },
  ]) {
    const response = await authenticatedPage.request.post("/api/agents/simulate", {
      headers: { Origin: new URL(playwrightBaseURL).origin },
      data: { config: { ...agent, system_prompt: "Unsaved test behavior.", ...invalid }, input: "Test this draft" },
    });
    expect(response.status()).toBe(400);
    expect((await response.json()).error).toMatch(/Attached Skill|Skills|Behavior prompt/);
    expect(await testData.getAgent(scopeHierarchy.project.id, agent.id)).toEqual(savedBefore);
  }
});

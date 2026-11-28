import { dataPinId } from "@/src/features/authoring/canvas/data-connections";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "../../fixtures";
import type { OrchestrationConfig } from "@/src/features/authoring";
import type { TrellisApp } from "../../pom";
import { createConnectedSkillOrchestration } from "../../support/testData";

test.use({ scopeMode: "isolated" });

type SkillSimulationRequestBody = {
  input?: Record<string, unknown>;
  thread_id?: string;
  resume_value?: string;
};

function toSseBody(events: Array<Record<string, unknown>>) {
  return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
}

async function stubSkillSimulation(
  page: Page,
  onRequest: (body: SkillSimulationRequestBody) => void
) {
  await page.route("**/api/skills/simulate", async (route) => {
    const body = JSON.parse(
      route.request().postData() || "{}"
    ) as SkillSimulationRequestBody;
    onRequest(body);

    const events = body.resume_value
      ? [
          {
            type: "node_end",
            node: "approval-interrupt",
            stateUpdates: { approval: body.resume_value },
            fullState: { approval: body.resume_value },
          },
          {
            type: "final",
            result: {
              extracted_data: {
                approval: body.resume_value,
              },
            },
          },
        ]
      : [
          {
            type: "interrupt",
            node: "approval-interrupt",
            nodeLabel: "Approval",
            feedbackRequest: "Ask whether the request should continue.",
          },
        ];

    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: toSseBody(events),
    });
  });
}

function buildMappedSkillOrchestration() {
  const orchestration = createConnectedSkillOrchestration();
  const triggerNode = orchestration.nodes.find((node) => node.id === "trigger");
  const responseNode = orchestration.nodes.find(
    (node) => node.id === "response"
  );

  if (!triggerNode || !responseNode) {
    throw new Error("Default skill orchestration is missing trigger/response.");
  }

  triggerNode.data = {
    ...triggerNode.data,
    expected_payload: {
      customer_name: "string",
    },
  };
  responseNode.data = {
    ...responseNode.data,
    inputs: [{ id: "customer_name", name: "customer_name", type: "string" }],
    input_mapping: { customer_name: "customer_name" },
  };
  orchestration.editor = { dataConnections: [{ id: "data-link:customer", source: "trigger", target: "response",
    sourceHandle: dataPinId("initialization_mapping", "customer_name"), targetHandle: dataPinId("input_mapping", "customer_name") }] };

  return orchestration;
}

function buildInterruptSkillOrchestration(): OrchestrationConfig {
  return {
    nodes: [
      {
        id: "trigger",
        type: "trigger",
        position: { x: 0, y: 0 },
        data: {
          label: "Trigger",
          expected_payload: {
            request: "string",
          },
          initialization_mapping: {},
        },
      },
      {
        id: "approval-interrupt",
        type: "interrupt",
        position: { x: 360, y: 0 },
        data: {
          label: "Approval",
          custom_instructions: "Ask whether the request should continue.",
        },
      },
      {
        id: "response",
        type: "response",
        position: { x: 720, y: 0 },
        data: {
          label: "Response",
          inputs: [{ id: "approval", name: "approval", type: "string" }],
          input_mapping: { approval: "approval" },
        },
      },
    ],
    edges: [
      {
        id: "trigger-approval",
        type: "shiftEdge",
        source: "trigger",
        target: "approval-interrupt",
        animated: true,
        style: { strokeWidth: 2 },
        data: { shift: 0 },
      },
      {
        id: "approval-response",
        type: "shiftEdge",
        source: "approval-interrupt",
        target: "response",
        animated: true,
        style: { strokeWidth: 2 },
        data: { shift: 0 },
      },
    ],
    viewport: { x: 0, y: 0, zoom: 1 },
    editor: { dataConnections: [{ id: "data-link:approval", source: "approval-interrupt", target: "response",
      sourceHandle: dataPinId("output_mapping", "human_input"), targetHandle: dataPinId("input_mapping", "approval") }] },
  };
}

async function readOptionalText(locator: Locator) {
  const isVisible = await locator.isVisible().catch(() => false);
  if (!isVisible) return "";

  return ((await locator.textContent()) ?? "").trim();
}

async function readSkillPlaygroundExecutionState(app: TrellisApp) {
  await app.skillDetails.playground.chatTab().click();
  await expect(app.skillDetails.playground.chatPanel()).toBeVisible();

  const bannerText = await readOptionalText(
    app.skillDetails.playground.errorBanner()
  );
  const chatText =
    ((await app.skillDetails.playground.chatPanel().textContent()) ?? "").trim();

  if (bannerText) {
    return `error-banner:${bannerText}`;
  }

  if (chatText.includes("❌ Execution failed.")) {
    return `chat-error:${chatText}`;
  }

  if (chatText.includes("Final Output")) {
    return "completed";
  }

  return "pending";
}

async function expectSkillPlaygroundExecutionCompleted(app: TrellisApp) {
  await expect
    .poll(() => readSkillPlaygroundExecutionState(app), {
      message: "Expected skill playground execution to reach a terminal state.",
    })
    .not.toBe("pending");

  const finalState = await readSkillPlaygroundExecutionState(app);
  expect(
    finalState,
    `Expected skill playground execution to complete successfully, got: ${finalState}`
  ).toBe("completed");
}

test("skill playground runs a deterministic skill and exposes final output plus state history", async ({
  app,
  authenticatedPage,
  scopeHierarchy,
  testData,
}) => {
  const skill = await testData.createNamespacedSkill("playground-run", {
    description: "Deterministic execution fixture for the skill playground.",
    orchestration: buildMappedSkillOrchestration(),
  });

  await app.skillDetails.goto(skill.id);
  await app.skillDetails.expectPathname(`/projects/${scopeHierarchy.project.id}/skills/${skill.id}`);
  await expect(app.skillDetails.editor.heading()).toHaveText(skill.name);

  await app.skillDetails.editor.testSkillButton().click();
  await expect(app.skillDetails.playground.root).toBeVisible();
  await expect(authenticatedPage.getByRole("status", { name: "Test configuration" })).toContainText(skill.name);

  await app.skillDetails.playground.inputFor("customer_name").fill("Avery");
  await app.skillDetails.playground.runButton().click();

  await expectSkillPlaygroundExecutionCompleted(app);
  await expect(app.skillDetails.playground.chatPanel()).toContainText("Avery");

  await app.skillDetails.playground.stateTab().click();
  await expect(app.skillDetails.playground.statePanel()).toContainText(
    "Response"
  );
  await expect(app.skillDetails.playground.statePanel()).toContainText(
    "customer_name"
  );
  await expect(app.skillDetails.playground.statePanel()).toContainText("Avery");

});

test("skill playground requires a typed value for every trigger field and sends structured input", async ({
  scopeHierarchy,
  app,
  authenticatedPage,
  testData,
}) => {
  const requests: SkillSimulationRequestBody[] = [];
  await authenticatedPage.route("**/api/skills/simulate", async (route) => {
    requests.push(route.request().postDataJSON() as SkillSimulationRequestBody);
    await route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: toSseBody([{ type: "final", result: { extracted_data: { customer_name: "Avery" } } }]),
    });
  });
  const orchestration = buildMappedSkillOrchestration();
  const trigger = orchestration.nodes.find((node) => node.id === "trigger")!;
  trigger.data = {
    ...trigger.data,
    expected_payload: {
      customer_name: "string",
      order_count: "number",
      priority: "boolean",
      tags: "array<string>",
    },
  };
  const skill = await testData.createNamespacedSkill("playground-validation", {
    description: "Execution fixture with typed trigger fields.",
    orchestration,
  });

  await app.skillDetails.goto(skill.id);
  await app.skillDetails.expectPathname(`/projects/${scopeHierarchy.project.id}/skills/${skill.id}`);
  await app.skillDetails.editor.testSkillButton().click();
  const playground = app.skillDetails.playground;
  await expect(playground.root).toBeVisible();
  await expect(playground.inputFor("priority")).toHaveAttribute("type", "checkbox");

  await playground.runButton().click();
  await expect(playground.inputFor("customer_name")).toHaveAttribute("aria-invalid", "true");
  await expect(playground.inputFor("customer_name")).toHaveAccessibleDescription(/Enter a value\./);
  await expect(playground.inputFor("order_count")).toHaveAccessibleDescription(/Enter a number\./);
  await expect(playground.inputFor("tags")).toHaveAccessibleDescription(/Enter a JSON value\./);
  // Focus moves to the first invalid field as displayed. Saved trigger fields come back in
  // jsonb key order, the same order the Trigger node shows them in.
  await expect(playground.inputForm().locator("[aria-invalid=true]").first()).toBeFocused();

  await playground.inputFor("customer_name").fill("Avery");
  await playground.inputFor("order_count").fill("3");
  await playground.inputFor("priority").check();
  await playground.inputFor("tags").fill('["vip", 1]');
  await playground.runButton().click();
  await expect(playground.inputFor("tags")).toHaveAccessibleDescription(/tags\[1\] must be a string\./);
  expect(requests).toHaveLength(0);

  await playground.inputFor("tags").fill('["vip", "west"]');
  await playground.runButton().click();

  await expectSkillPlaygroundExecutionCompleted(app);
  expect(requests).toHaveLength(1);
  expect(requests[0]?.input).toEqual({
    customer_name: "Avery",
    order_count: 3,
    priority: true,
    tags: ["vip", "west"],
  });
});

test("skill playground pauses for human input and resumes on the same thread", async ({
  scopeHierarchy,
  app,
  authenticatedPage,
  testData,
}) => {
  const requests: SkillSimulationRequestBody[] = [];
  await stubSkillSimulation(authenticatedPage, (body) => requests.push(body));

  const skill = await testData.createNamespacedSkill("playground-interrupt", {
    description: "Execution fixture that pauses for human input.",
    orchestration: buildInterruptSkillOrchestration(),
  });

  await app.skillDetails.goto(skill.id);
  await app.skillDetails.expectPathname(`/projects/${scopeHierarchy.project.id}/skills/${skill.id}`);
  await app.skillDetails.editor.testSkillButton().click();
  await expect(app.skillDetails.playground.root).toBeVisible();

  await app.skillDetails.playground.inputFor("request").fill("Publish the draft");
  await app.skillDetails.playground.runButton().click();

  await app.skillDetails.playground.chatTab().click();
  await expect(app.skillDetails.playground.chatPanel()).toBeVisible();
  await expect(app.skillDetails.playground.chatPanel()).toContainText(
    "Waiting for Human Input",
    { timeout: 30_000 }
  );
  await expect(app.skillDetails.playground.chatPanel()).toContainText(
    "Approval",
    { timeout: 30_000 }
  );

  await app.skillDetails.playground.inputField().fill("Approved");
  await app.skillDetails.playground.sendButton().click();

  await expectSkillPlaygroundExecutionCompleted(app);
  await expect(app.skillDetails.playground.chatPanel()).toContainText("Approved");
  await app.skillDetails.playground.stateTab().click();
  await expect(app.skillDetails.playground.statePanel()).toContainText(
    "Approval"
  );
  await expect(app.skillDetails.playground.statePanel()).toContainText(
    "Approved"
  );

  expect(requests).toHaveLength(2);
  expect(requests[0]?.input).toEqual({ request: "Publish the draft" });
  expect(requests[1]?.resume_value).toBe("Approved");
  expect(requests[1]).not.toHaveProperty("input");
  expect(requests[1]?.thread_id).toBe(requests[0]?.thread_id);
});

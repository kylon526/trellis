import { test, expect } from "../../fixtures";
import { createConnectedSkillOrchestration } from "../../support/testData";

test.use({ scopeMode: "isolated" });

test("skill graph connects input to response and persists the graph after reload", async ({
  app,
  authenticatedPage: page,
  testData,
  scopeHierarchy,
}) => {
  const orchestration = createConnectedSkillOrchestration();
  // Keep the incomplete Response as a draft until its inputs are connected.
  orchestration.edges = [];
  orchestration.nodes.find((node) => node.type === "trigger")!.data.expected_payload = {
    customer: "string",
  };
  orchestration.nodes.find((node) => node.type === "response")!.data.inputs = [{ id: "name", name: "name", type: "string" }];
  const skill = await testData.createNamespacedSkill("graph-save", { orchestration });
  await app.skillDetails.goto(skill.id);

  const graph = page.getByRole("region", { name: "Skill graph", exact: true });
  const source = app.skillDetails.editor.canvasNodeById("trigger");
  const target = app.skillDetails.editor.canvasNodeById("response");
  await source.getByRole("button", { name: "Output customer", exact: true }).dragTo(
    target.getByRole("button", { name: "Input name", exact: true })
  );
  const wire = graph.getByRole("button", {
    name: "Data connection Trigger to Response",
    exact: true,
  });
  await expect(wire).toHaveCount(1);
  await source.getByLabel("Execution output", { exact: true }).dragTo(
    target.getByLabel("Execution input", { exact: true })
  );
  await app.skillDetails.editor.saveChangesButton().click();

  await expect.poll(async () => {
    const saved = (await testData.getSkill(scopeHierarchy.project.id, skill.id)).orchestration!;
    return {
      binding: saved.nodes.find((node) => node.id === "response")?.data.input_mapping,
      dataWires: saved.editor?.dataConnections?.length,
      executionEdges: saved.edges.length,
    };
  }).toEqual({ binding: { name: "customer" }, dataWires: 1, executionEdges: 1 });

  await page.reload();
  await expect(wire).toHaveCount(1);
  await expect(graph.getByRole("button", {
    name: "Execution connection Trigger to Response",
    exact: true,
  })).toHaveCount(1);
});

test("skill graph rejects saving a response with a missing required connection", async ({
  app,
  authenticatedPage: page,
  testData,
}) => {
  const orchestration = createConnectedSkillOrchestration();
  orchestration.edges = [];
  orchestration.nodes.find((node) => node.type === "response")!.data.inputs = [{ id: "result", name: "result", type: "string" }];
  const skill = await testData.createNamespacedSkill("required-input-save", { orchestration });
  await app.skillDetails.goto(skill.id);
  await app.skillDetails.editor.canvasNodeById("trigger")
    .getByLabel("Execution output", { exact: true }).dragTo(
      app.skillDetails.editor.canvasNodeById("response")
        .getByLabel("Execution input", { exact: true })
    );
  await app.skillDetails.editor.saveChangesButton().click();
  await expect(page.getByText(
    "Connect required inputs before saving the skill: Response (result).",
    { exact: true }
  )).toBeVisible();
});

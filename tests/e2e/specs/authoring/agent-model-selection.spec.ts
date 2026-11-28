import { test, expect } from "../../fixtures";
import { createDefaultModelConfig, resolveAgentModel } from "@/src/features/authoring";

test.use({ scopeMode: "isolated" });

test("Agent model and reasoning settings survive editor save, partial update, and reload", async ({ app, authenticatedPage: page, scopeHierarchy, testData }) => {
  const agent = await testData.createNamespacedAgent("model-selection");
  await app.agentDetails.goto(agent.id);
  const advanced = app.agentDetails.editor.advancedConfigurationButton();
  await expect(advanced).toHaveAccessibleDescription("Shared Agent default model");
  await advanced.click();
  await expect(advanced).toHaveAttribute("aria-expanded", "true");
  await page.getByLabel("Use a custom Agent model").check();
  await page.getByLabel("Agent model", { exact: true }).selectOption("gpt-6.1-terra");
  await page.getByLabel("Agent reasoning level", { exact: true }).selectOption("xhigh");
  await app.agentDetails.editor.saveButton().click();
  const route = `/api/agents/${agent.id}?projectId=${scopeHierarchy.project.id}`;
  await expect.poll(async () => (await (await page.request.get(route)).json()).agent.model)
    .toMatchObject({ model_name: "gpt-6.1-terra", reasoning_effort: "xhigh" });
  await page.request.put(route, { data: { description: "Preserve model selection" } });
  await page.reload();
  await expect(advanced).toHaveAttribute("aria-expanded", "false");
  await advanced.click();
  await expect(page.getByLabel("Agent model", { exact: true })).toHaveValue("gpt-6.1-terra");
  await expect(page.getByLabel("Agent reasoning level", { exact: true })).toHaveValue("xhigh");
  const bad = await page.request.put(route, { data: { model: { model_name: "not-a-model", reasoning_effort: "max" } } });
  expect(bad.status()).toBe(400);
  expect((await (await page.request.get(route)).json()).agent.model.model_name).toBe("gpt-6.1-terra");
  await page.getByLabel("Use a custom Agent model").uncheck();
  await app.agentDetails.editor.saveButton().click();
  await expect.poll(async () => (await (await page.request.get(route)).json()).agent.model).toBeNull();
});

test("execution resolves the saved Agent model and compatible fast/reasoning profiles", () => {
  expect(resolveAgentModel({}).reasoning_effort).toBe("high");
  expect(resolveAgentModel({}, "fast").reasoning_effort).toBe("none");
  const model = createDefaultModelConfig({ model_name: "gpt-6.1-sol", reasoning_effort: "xhigh", max_tokens: 8192 });
  expect(resolveAgentModel({ model }, "reasoning")).toEqual(model);
  expect(resolveAgentModel({ model }, "fast")).toEqual({ ...model, reasoning_effort: "low" });
  expect(model.reasoning_effort).toBe("xhigh");
  const luna = createDefaultModelConfig({ model_name: "gpt-6-luna", reasoning_effort: "high" });
  expect(resolveAgentModel({ model: luna }, "fast")).toEqual({ ...luna, reasoning_effort: "none" });
});

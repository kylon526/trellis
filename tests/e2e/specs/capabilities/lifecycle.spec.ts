import { test, expect } from "../../fixtures";

test.use({ scopeMode: "isolated" });

test("Tool nodes create, configure, and delete through the Skill save flow", async ({
  app, authenticatedPage: page, scopeHierarchy, testData,
}) => {
  const skill = await testData.createNamespacedSkill("tool-lifecycle");
  await app.skillDetails.goto(skill.id);
  const graph = page.getByRole("region", { name: "Skill graph", exact: true });
  await graph.click({ position: { x: 20, y: 20 } });
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("dialog", { name: "Graph actions" }).getByRole("button", { name: "Tool", exact: true }).click();
  await expect(page.getByLabel("Tool name", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Tool description", { exact: true })).toHaveCount(0);
  await page.getByLabel("Tool Prompt (Optional)", { exact: true }).fill("Return a structured answer.");
  const created = graph.getByRole("group", { name: "Tool node", exact: true });
  await expect(created).toHaveCount(1);
  await created.getByRole("button", { name: "Add output", exact: true }).click();
  const outputName = created.getByRole("textbox", { name: "Output name", exact: true });
  await expect(outputName).toBeFocused();
  await outputName.fill("answer");
  await outputName.press("Enter");
  await expect(created.getByRole("button", { name: "Output answer", exact: true })).toBeVisible();
  await app.skillDetails.editor.saveChangesButton().click();
  await expect.poll(async () => {
    const saved = await testData.getSkill(scopeHierarchy.project.id, skill.id);
    return saved.orchestration!.nodes.find(node => node.type === "tool")?.data.tool;
  }).toEqual({ name: "Tool", description: "", prompt_template: "Return a structured answer.", input_schema: {}, output_schema: { answer: "string" } });
  await page.reload();
  const saved = await testData.getSkill(scopeHierarchy.project.id, skill.id);
  const node = saved.orchestration!.nodes.find(node => node.type === "tool")!;
  const surface = app.skillDetails.editor.canvasNodeById(node.id);
  await app.skillDetails.editor.canvasNodeById("trigger").getByLabel("Execution output", { exact: true })
    .dragTo(surface.getByLabel("Execution input", { exact: true }));
  const response = app.skillDetails.editor.canvasNodeById("response");
  await surface.getByLabel("Execution output", { exact: true }).dragTo(response.getByLabel("Execution input", { exact: true }));
  await surface.getByRole("button", { name: "Output answer", exact: true })
    .dragTo(response.getByRole("button", { name: "Input Add input", exact: true }));
  await app.skillDetails.editor.saveChangesButton().click();
  await expect.poll(async () => {
    const graph = (await testData.getSkill(scopeHierarchy.project.id, skill.id)).orchestration!;
    return graph.editor?.dataConnections?.some(wire => wire.source === node.id && wire.target === "response");
  }).toBe(true);
  await surface.click({ button: "right" });
  await page.getByRole("menu", { name: "Node actions" }).getByRole("menuitem", { name: "Delete", exact: true }).click();
  await expect(surface).toHaveCount(0);
  await app.skillDetails.editor.saveChangesButton().click();
  await expect.poll(async () => (await testData.getSkill(scopeHierarchy.project.id, skill.id)).orchestration!.nodes.some(node => node.type === "tool")).toBe(false);
});

test("mcp server editor supports auth and custom header configuration on create", async ({
  app,
  authenticatedPage,
  scopeHierarchy,
  testData,
}) => {
  const serverName = testData.buildNamespacedName("server-lifecycle");
  const serverUrl = "https://example.com/mcp/playwright-lifecycle";
  const healthUrl = "https://example.com/mcp/playwright-lifecycle/health";
  const headerOne = "X-Tenant-ID";
  const headerTwo = "X-Trace-Id";

  await app.mcpServers.goto();
  await app.mcpServers.expectPathname(`/projects/${scopeHierarchy.project.id}/mcp-servers`);
  await expect(app.mcpServers.heading()).toBeVisible();

  await app.mcpServers.addServerButton().click();
  await app.mcpServerDetails.expectPathname(`/projects/${scopeHierarchy.project.id}/mcp-servers/new`);
  await expect(app.mcpServerDetails.topPanel.title()).toHaveText(
    "Add MCP Server"
  );

  await app.mcpServerDetails.serverNameField().fill(serverName);
  await app.mcpServerDetails.serverUrlField().fill(serverUrl);
  await app.mcpServerDetails.healthUrlField().fill(healthUrl);
  await app.mcpServerDetails.authOption("bearer").click();
  await app.mcpServerDetails.authTokenField().fill("playwright-secret-token");

  await app.mcpServerDetails.addHeaderButton().click();
  await app.mcpServerDetails.headerKeyFields().nth(0).fill(headerOne);

  await app.mcpServerDetails.addHeaderButton().click();
  await app.mcpServerDetails.headerKeyFields().nth(1).fill(headerTwo);
  await app.mcpServerDetails.headerRequiredToggles().nth(1).click();

  await app.mcpServerDetails.topPanel.saveButton().click();

  await authenticatedPage.waitForURL(/\/mcp-servers$/);
  await expect(app.mcpServers.serverCard(serverName)).toBeVisible();
  await expect(app.mcpServers.serverCard(serverName)).toContainText(serverUrl);

  await expect
    .poll(async () => {
      const servers = await testData.listMcpServers(scopeHierarchy.project.id);
      const created = servers.find((server) => server.name === serverName);
      if (!created) return null;

      const saved = await testData.getMcpServer(
        scopeHierarchy.project.id,
        created.id
      );

      return {
        auth_type: saved.auth_type,
        custom_header_keys: saved.custom_header_keys,
        has_auth_token: saved.has_auth_token,
        health_url: saved.health_url || "",
      };
    })
    .toEqual({
      auth_type: "bearer",
      custom_header_keys: [
        { key: headerOne, required: true, source: "runtime" },
        { key: headerTwo, required: false, source: "runtime" },
      ],
      has_auth_token: true,
      health_url: healthUrl,
    });

  await app.mcpServers.deleteButton(serverName).click();
  await app.confirmationDialog.expectVisible();
  await expect(app.confirmationDialog.root).toContainText(serverName);
  await app.confirmationDialog.confirmButton().click();

  await expect(app.mcpServers.serverCard(serverName)).toHaveCount(0);
  await expect
    .poll(async () => {
      const servers = await testData.listMcpServers(scopeHierarchy.project.id);
      return servers.some((server) => server.name === serverName);
    })
    .toBe(false);
});

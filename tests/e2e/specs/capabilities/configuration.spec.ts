import { test, expect } from "../../fixtures";

test.use({ scopeMode: "isolated" });

test("Tool definitions edit, save, reload, and discard with their Skill", async ({
  app, authenticatedPage: page, scopeHierarchy, testData,
}) => {
  const tool = { name: "Tool", description: "Initial description.", prompt_template: "Return a normalized result.", input_schema: {}, output_schema: {} };
  const skill = await testData.createNamespacedSkill("tool-definition", { orchestration: {
    nodes: [{ id: "trigger", type: "trigger", position: { x: 0, y: 0 }, data: { label: "Trigger" } },
      { id: "owned-tool", type: "tool", position: { x: 250, y: 100 }, data: { label: "Tool", tool } }],
    edges: [], viewport: { x: 0, y: 0, zoom: 1 },
  } });
  await app.skillDetails.goto(skill.id);
  await app.skillDetails.editor.canvasNodeById("owned-tool").click();
  await expect(page.getByLabel("Tool Prompt (Optional)", { exact: true })).toHaveText(tool.prompt_template);
  const prompt = "Return an enriched result.";
  await page.getByLabel("Tool Prompt (Optional)", { exact: true }).fill(prompt);
  expect((await testData.getSkill(scopeHierarchy.project.id, skill.id)).orchestration!.nodes.find(node => node.type === "tool")!.data.tool!.prompt_template).toBe(tool.prompt_template);
  await app.skillDetails.editor.saveChangesButton().click();
  await expect.poll(async () => (await testData.getSkill(scopeHierarchy.project.id, skill.id)).orchestration!.nodes.find(node => node.type === "tool")!.data.tool!.prompt_template).toBe(prompt);
  await page.reload();
  await app.skillDetails.editor.canvasNodeById("owned-tool").click();
  await expect(page.getByLabel("Tool Prompt (Optional)", { exact: true })).toHaveText(prompt);
  await page.getByLabel("Tool Prompt (Optional)", { exact: true }).fill("Discard this prompt.");
  await app.skillDetails.sidebar.skillsLink().click();
  await app.skillDetails.unsavedChangesDialog.discardButton().click();
  await app.skills.editButton(skill.name).click();
  await app.skillDetails.editor.canvasNodeById("owned-tool").click();
  await expect(page.getByLabel("Tool Prompt (Optional)", { exact: true })).toHaveText(prompt);
});

test("MCP editor loads immutable definitions and saves structural edits as a new connection", async ({
  app,
  authenticatedPage,
  scopeHierarchy,
  testData,
}) => {
  const server = await testData.createNamespacedMcpServer("server-editor-save", {
    url: "https://example.com/mcp/playwright",
    health_url: "https://example.com/mcp/playwright/health",
  });

  await app.mcpServerDetails.goto(server.id);
  await app.mcpServerDetails.expectPathname(`/projects/${scopeHierarchy.project.id}/mcp-servers/${server.id}`);

  await expect(app.mcpServerDetails.topPanel.title()).toHaveText(server.name);
  await expect(app.mcpServerDetails.serverNameField()).toHaveValue(server.name);
  await expect(app.mcpServerDetails.serverUrlField()).toHaveValue(server.url);
  await expect(app.mcpServerDetails.healthUrlField()).toHaveValue(
    server.health_url || ""
  );

  const updatedUrl = "https://example.com/mcp/playwright-updated";
  const updatedHealthUrl = "https://example.com/mcp/playwright-updated/health";
  const updatedName = testData.buildNamespacedName("replacement-server");

  await expect(app.mcpServerDetails.serverUrlField()).toBeDisabled();
  await expect(app.mcpServerDetails.healthUrlField()).toBeDisabled();
  await authenticatedPage.getByRole("button", { name: "Create new connection", exact: true }).click();
  await app.mcpServerDetails.serverNameField().fill(updatedName);
  await app.mcpServerDetails.serverUrlField().fill(updatedUrl);
  await app.mcpServerDetails.healthUrlField().fill(updatedHealthUrl);
  await app.mcpServerDetails.topPanel.saveButton().click();

  await authenticatedPage.waitForURL(/\/mcp-servers$/);
  await expect(app.mcpServers.heading()).toBeVisible();
  await expect(app.mcpServers.serverCard(updatedName)).toContainText(updatedUrl);

  await expect
    .poll(async () => {
      const servers = await testData.listMcpServers(scopeHierarchy.project.id);
      const replacement = servers.find(candidate => candidate.name === updatedName);
      const saved = replacement ? await testData.getMcpServer(scopeHierarchy.project.id, replacement.id) : null;
      return {
        url: saved?.url,
        health_url: saved?.health_url || "",
      };
    })
    .toEqual({
      url: updatedUrl,
      health_url: updatedHealthUrl,
    });
  const replacement = (await testData.listMcpServers(scopeHierarchy.project.id)).find(candidate => candidate.name === updatedName)!;
  expect(replacement.id).not.toBe(server.id);
  expect(await testData.getMcpServer(scopeHierarchy.project.id, server.id)).toMatchObject({
    name: server.name, url: server.url, health_url: server.health_url,
  });
});

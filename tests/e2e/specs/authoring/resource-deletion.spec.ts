import { expect, test } from "../../fixtures";
import { DEFAULT_SKILL_CONFIG } from "@/src/features/authoring";

test.use({ scopeMode: "isolated" });

test("API blocks all referenced resources, ignores force, and allows deletion after explicit detachment", async ({ authenticatedPage: page, scopeHierarchy, testData }) => {
  const projectId = scopeHierarchy.project.id;
  const server = await testData.createNamespacedMcpServer("protected-server", { status: "Inactive" });
  const skill = await testData.createNamespacedSkill("protected-skill", {
    orchestration: { ...DEFAULT_SKILL_CONFIG.orchestration!, nodes: [
      ...DEFAULT_SKILL_CONFIG.orchestration!.nodes,
      { id: "mcp", type: "mcp_node", position: { x: 0, y: 200 }, data: { label: "MCP", serverId: server.id } },
    ] },
  });
  const agent = await testData.createNamespacedAgent("protected-agent", { skills: [skill.id] });
  for (const [path, resource, consumer] of [["skills", skill, agent], ["mcp-servers", server, skill]] as const) {
    const response = await page.request.delete(`/api/${path}/${resource.id}?projectId=${projectId}&force=1`);
    expect(response.status()).toBe(409);
    const payload = await response.json();
    expect(payload.consumers || payload.error.details.consumers).toEqual([
      expect.objectContaining({ id: consumer.id, name: consumer.name, href: `/projects/${projectId}/${path === "skills" ? "agents" : "skills"}/${consumer.id}` }),
    ]);
    expect((await page.request.get(`/api/${path}/${resource.id}?projectId=${projectId}`)).status()).toBe(200);
  }
  expect((await testData.getAgent(projectId, agent.id)).skills).toEqual([skill.id]);
  expect((await page.request.put(`/api/agents/${agent.id}?projectId=${projectId}`, { data: { skills: [] } })).status()).toBe(200);
  expect((await page.request.put(`/api/skills/${skill.id}?projectId=${projectId}`, { data: { orchestration: DEFAULT_SKILL_CONFIG.orchestration } })).status()).toBe(200);
  for (const [path, resource] of [["skills", skill], ["mcp-servers", server]] as const) {
    expect((await page.request.delete(`/api/${path}/${resource.id}?projectId=${projectId}`)).status()).toBe(200);
    expect((await page.request.delete(`/api/${path}/${resource.id}?projectId=${projectId}`)).status()).toBe(404);
    expect((await page.request.get(`/api/${path}/${resource.id}?projectId=${projectId}`)).status()).toBe(404);
  }
});

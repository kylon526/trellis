import { expect, test } from "@playwright/test";
import { DEFAULT_SKILL_CONFIG, copyToolDefinition, type ToolDefinition, type SkillConfig } from "@/src/features/authoring";
import type { MCPServerConfig } from "@/src/features/capabilities";
import { generateManifest, compileAssignedSkills } from "@/src/features/execution/skills";

const tool: ToolDefinition = {
  name: "Current Tool", description: "",
  prompt_template: "Current prompt", input_schema: {}, output_schema: {},
};
const server: MCPServerConfig = {
  id: "server", project_id: "project", name: "Current Server", url: "https://current.example.test",
  auth_type: "none", custom_header_keys: [], status: "Active",
};
const skill: SkillConfig = {
  ...DEFAULT_SKILL_CONFIG, id: "skill", project_id: "project", name: "Current Skill",
  // Node definitions and MCP references are authoritative.
  mcp_servers: [],
  orchestration: {
    viewport: { x: 0, y: 0, zoom: 1 },
    nodes: [
      ...DEFAULT_SKILL_CONFIG.orchestration!.nodes,
      { id: "tool-node", type: "tool", position: { x: 0, y: 100 }, data: { label: "Tool", tool: copyToolDefinition(tool) } },
      { id: "mcp-node", type: "mcp_node", position: { x: 0, y: 200 }, data: { label: "Server", serverId: server.id, toolName: "lookup" } },
    ],
    edges: [
      { id: "first", source: "trigger", target: "tool-node" },
      { id: "second", source: "tool-node", target: "mcp-node" },
    ],
  },
};

test("next compilation uses saved Tool and Server changes instead of cached manifests", () => {
  const old = generateManifest(skill, [server]);
  const saved = { ...skill, compiled_manifest: old };
  const updatedTool = { ...tool, prompt_template: "Updated prompt", output_schema: { answer: "string" } };
  const updatedServer = { ...server, url: "https://updated.example.test" };
  const updated = { ...saved, orchestration: structuredClone(saved.orchestration!) };
  updated.orchestration.nodes.find(node => node.type === "tool")!.data.tool = copyToolDefinition(updatedTool);
  const [current] = compileAssignedSkills([skill.id], [updated], [updatedServer]);
  expect(current.compiled_manifest!.resolved_skills["tool-node"].prompt_template).toBe("Updated prompt");
  expect(current.compiled_manifest!.resolved_skills["tool-node"].output_schema).toEqual({ answer: "string" });
  expect(current.compiled_manifest!.resolved_mcp_servers.server.url).toBe(updatedServer.url);
});

test("Agent uses the current Skill graph and rejects deleted attachments", () => {
  const cached = generateManifest(skill, [server]);
  const changed = { ...skill, compiled_manifest: cached, orchestration: DEFAULT_SKILL_CONFIG.orchestration };
  const [current] = compileAssignedSkills([skill.id], [changed], []);
  expect(current.compiled_manifest!.graph_topology.nodes.map(node => node.id)).toEqual(["trigger"]);
  expect(() => compileAssignedSkills(["deleted"], [skill], [server])).toThrow(/Attached Skill deleted is missing/);
});

test("missing active dependencies fail clearly while disconnected drafts remain usable", () => {
  const invalid = structuredClone(skill);
  delete invalid.orchestration!.nodes.find(node => node.type === "tool")!.data.tool;
  expect(() => generateManifest(invalid, [server])).toThrow(/missing its Tool definition/);
  expect(() => generateManifest(skill, [])).toThrow(/missing MCP Server server/);
  const disconnected = { ...skill, orchestration: { ...skill.orchestration!, edges: [] } };
  expect(generateManifest(disconnected, []).graph_topology.nodes.map(node => node.id)).toEqual(["trigger"]);
});

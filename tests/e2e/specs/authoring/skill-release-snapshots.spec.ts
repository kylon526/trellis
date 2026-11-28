import { test, expect } from "@playwright/test";
import { createDefaultModelConfig, DEFAULT_SKILL_CONFIG, type ToolManifestNode } from "@/src/features/authoring";
import { prepareSkillRelease } from "@/src/features/authoring/releases/skill-releases";
import { snapshotHash } from "@/src/features/authoring/releases/snapshot";
import type { WorkingSkill } from "@/src/features/authoring/releases/types";
import type { MCPServerConfig, McpToolDefinition } from "@/src/features/capabilities";

const server: MCPServerConfig = {
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", project_id: "11111111-1111-4111-8111-111111111111",
  name: "Connection", url: "https://example.com/mcp", auth_type: "bearer", status: "Active",
  auth_token: "SENTINEL_CONNECTION_SECRET", credential_generation: 1,
  custom_header_keys: [{ key: "X-Collection", required: true, source: "runtime" }],
};

function skill(): WorkingSkill {
  return { ...DEFAULT_SKILL_CONFIG, id: "22222222-2222-4222-8222-222222222222", project_id: server.project_id,
    name: "Release fixture", draft_revision: 3, next_release_version: 1,
    model: createDefaultModelConfig({ model_name: "gpt-6.1-terra", reasoning_effort: "high" }),
    orchestration: { nodes: [DEFAULT_SKILL_CONFIG.orchestration!.nodes[0],
      { id: "tool", type: "tool", position: { x: 120, y: 100 }, data: { label: "Lookup",
        tool: { name: "Lookup", description: "", prompt_template: "Original prompt", input_schema: {}, output_schema: {} },
        model: createDefaultModelConfig({ model_name: "gpt-6.1-sol", reasoning_effort: "xhigh" }) } },
      { id: "mcp", type: "mcp_node", position: { x: 240, y: 100 }, data: { label: "Remote", serverId: server.id, toolName: "lookup" } }],
      edges: [{ id: "first", source: "trigger", target: "tool" }, { id: "second", source: "tool", target: "mcp" }],
      viewport: { x: 30, y: 20, zoom: 0.8 }, editor: { dataConnections: [] } } };
}
const actions: McpToolDefinition[] = [{ name: "lookup", inputSchema: { type: "object", properties: { query: { type: "string" } } }, outputSchema: { type: "object", properties: { result: { type: "string" } } } }];

test("Skill releases capture source, models, prompts, schemas, and immutable connections without credentials", async () => {
  const draft = skill();
  const remoteActions = structuredClone(actions);
  const prepared = await prepareSkillRelease(draft, [server], async () => remoteActions);
  const serialized = JSON.stringify(prepared);
  expect(serialized).not.toContain(server.auth_token!);
  expect(serialized).not.toContain('"credential_generation"');
  expect(prepared.source.orchestration?.viewport).toEqual(draft.orchestration!.viewport);
  expect(prepared.manifest.effective_models.skill.modelName).toBe("gpt-6.1-terra");
  expect(prepared.manifest.effective_models.tools.tool.modelName).toBe("gpt-6.1-sol");
  expect(prepared.manifest.effective_models.tools.tool.reasoning.effort).toBe("xhigh");
  expect(prepared.manifest.effective_models.skill).not.toHaveProperty("temperature");
  expect(prepared.manifest.engine_prompts.skill_system_wrapper).toContain("SYSTEM INSTRUCTIONS");
  // Path Selectors, Responses, Triggers, and Interrupts no longer use model prompts.
  expect(Object.keys(prepared.manifest.engine_prompts).sort()).toEqual(["global_persona", "skill_system_wrapper"]);
  expect(prepared.connectionIds).toEqual([server.id]);
  expect(prepared.manifest.mcp_actions.mcp.input_schema.properties).toHaveProperty("query");
  remoteActions[0].inputSchema!.properties = { changed: { type: "number" } };
  (draft.orchestration!.nodes[1] as ToolManifestNode).data.tool!.prompt_template = "New prompt";
  draft.model.model_name = "gpt-6-luna";
  expect(prepared.manifest.resolved_skills.tool.prompt_template).toBe("Original prompt");
  expect(prepared.manifest.mcp_actions.mcp.input_schema.properties).toHaveProperty("query");
  expect(prepared.manifest.effective_models.skill.modelName).toBe("gpt-6.1-terra");
  const rotated = await prepareSkillRelease(skill(), [{ ...server, auth_token: "ROTATED_SENTINEL", credential_generation: 2 }], async () => actions);
  expect(rotated.hash).toBe(prepared.hash);
  expect(prepared.hash).toBe(snapshotHash({ source_json: prepared.source, execution_manifest_json: prepared.manifest }));
});

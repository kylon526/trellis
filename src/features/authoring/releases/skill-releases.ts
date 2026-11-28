import type { SupabaseClient } from "@supabase/supabase-js";
import { getNodeDataPinDefinitions, getUnconnectedRequiredInputs } from "@/src/features/authoring";
import { generateManifest, loadLiveSkillDependencies } from "@/src/features/execution/skills";
import type { MCPServerConfig, McpToolDefinition, McpJsonSchema } from "@/src/features/capabilities";
import { mcpDefinition } from "@/src/features/capabilities";
import { createAdminClient } from "@/src/infrastructure/supabase/admin";
import { McpClient } from "@/src/infrastructure/mcp/McpClient";
import { resolveMcpCredentials } from "@/src/infrastructure/mcp/credentials";
import { ReleaseError, assertReleaseUuid, captureModel, jsonSnapshot, mapReleaseDatabaseError, parseReleaseRequest, snapshotHash, workingSource } from "./snapshot";
import type { SkillRelease, SkillReleaseManifest, WorkingSkill } from "./types";

type DiscoverTools = (server: MCPServerConfig) => Promise<McpToolDefinition[]>;

async function discoverTools(server: MCPServerConfig): Promise<McpToolDefinition[]> {
  const client = new McpClient(server, {}, undefined, () => resolveMcpCredentials(server.id, server.project_id));
  const result = await client.listTools();
  if (!result.success || !Array.isArray(result.data)) throw new ReleaseError("RELEASE_NOT_READY", 422, `Could not discover actions for connection ${server.name}. Check its credentials and availability.`);
  return result.data as unknown as McpToolDefinition[];
}

function actionSchema(value: unknown, nodeId: string): McpJsonSchema {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || !("type" in value) || value.type !== "object") {
    throw new ReleaseError("RELEASE_NOT_READY", 422, `MCP action on node ${nodeId} needs a supported object schema.`);
  }
  const check = (item: unknown) => {
    if (!item || typeof item !== "object") return;
    if ("$ref" in item || "$dynamicRef" in item) throw new ReleaseError("RELEASE_NOT_READY", 422, `MCP schema references on node ${nodeId} are not supported by this compiler contract.`);
    Object.values(item).forEach(check);
  };
  check(value);
  return jsonSnapshot(value) as McpJsonSchema;
}

// This prepares only JSON configuration. Credentials exist solely inside the
// discovery transport and never enter source, manifests, hashes, or references.
export async function prepareSkillRelease(skill: WorkingSkill, servers: MCPServerConfig[], discover: DiscoverTools = discoverTools) {
  const source = workingSource(skill);
  const compiled = generateManifest(jsonSnapshot(source), servers);
  const manifest: SkillReleaseManifest = {
    ...compiled, snapshot_schema_version: 1, compiler_contract_version: 1,
    effective_models: { skill: captureModel(skill.model).adapter, tools: {} },
    mcp_actions: {}, connection_definitions: {},
    persistence: skill.persistence ?? null,
    interrupts: (skill as unknown as Record<string, unknown>).interrupts ?? null,
    custom_types: (skill as unknown as Record<string, unknown>).custom_types ?? {},
  };
  for (const [id, tool] of Object.entries(compiled.resolved_skills)) {
    manifest.effective_models.tools[id] = captureModel(tool.model ?? skill.model).adapter;
  }
  const discovered = new Map<string, Promise<McpToolDefinition[]>>();
  for (const node of compiled.graph_topology.nodes) {
    if (node.type !== "mcp_node") continue;
    const server = servers.find(server => server.id === node.data.serverId && server.project_id === skill.project_id);
    const actionName = node.data.toolName;
    if (!server || !actionName) throw new ReleaseError("RELEASE_NOT_READY", 422, `Choose a Project-local connection and action for node ${node.id}.`);
    if (!discovered.has(server.id)) discovered.set(server.id, discover(server));
    const action = (await discovered.get(server.id)!).find(action => action?.name === actionName);
    if (!action) throw new ReleaseError("RELEASE_NOT_READY", 422, `Action ${actionName} is missing on connection ${server.name}.`);
    manifest.mcp_actions[node.id] = {
      connection_id: server.id, action_name: actionName,
      input_schema: actionSchema(action.inputSchema, node.id),
      ...(action.outputSchema === undefined ? {} : { output_schema: actionSchema(action.outputSchema, node.id) }),
    };
    manifest.connection_definitions[server.id] = mcpDefinition(server);
  }
  if (source.orchestration) {
    const mcpTools = Object.fromEntries(await Promise.all([...discovered].map(async ([id, tools]) => [id, await tools])));
    const missing = getUnconnectedRequiredInputs(source.orchestration, id => {
      const node = source.orchestration!.nodes.find(node => node.id === id);
      return node ? getNodeDataPinDefinitions(node, { mcpTools }) : [];
    });
    if (missing.length) throw new ReleaseError("RELEASE_NOT_READY", 422,
      `Connect required action inputs before releasing: ${missing.map(pin => `${pin.nodeLabel} (${pin.inputKey})`).join(", ")}.`);
  }
  const execution = jsonSnapshot(manifest);
  return { source, manifest: execution, connectionIds: Object.keys(execution.connection_definitions).sort(),
    hash: snapshotHash({ source_json: source, execution_manifest_json: execution }) };
}

export async function createSkillRelease(supabase: SupabaseClient, actorId: string, projectId: string, skillId: string, input: unknown): Promise<SkillRelease> {
  assertReleaseUuid(projectId); assertReleaseUuid(skillId);
  const request = parseReleaseRequest(input);
  const { data, error } = await supabase.from("skills").select("*").eq("project_id", projectId).eq("id", skillId).maybeSingle();
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load the saved Skill.");
  if (!data) throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "Skill not found.");
  const skill = data as WorkingSkill;
  if (skill.draft_revision !== request.expectedRevision) throw new ReleaseError("SOURCE_REVISION_CHANGED", 409, "The Skill changed. Reload and review it before creating a release.");
  const { projectServers } = await loadLiveSkillDependencies(supabase, projectId);
  const prepared = await prepareSkillRelease(skill, projectServers);
  const result = await createAdminClient().rpc("create_skill_release", {
    p_project_id: projectId, p_skill_id: skillId, p_actor_id: actorId, p_expected_revision: request.expectedRevision,
    p_source: prepared.source, p_manifest: prepared.manifest, p_hash: prepared.hash,
    p_connection_ids: prepared.connectionIds, p_changelog: request.changelog, p_release_notes: request.releaseNotes,
  });
  if (result.error) mapReleaseDatabaseError(result.error);
  return result.data as SkillRelease;
}

export async function listSkillReleases(supabase: SupabaseClient, projectId: string, skillId: string) {
  assertReleaseUuid(projectId); assertReleaseUuid(skillId);
  const { data, error } = await supabase.from("skill_releases")
    .select("id,project_id,skill_id,version,source_revision,snapshot_schema_version,compiler_contract_version,content_hash,created_at,created_by,changelog,release_notes")
    .eq("project_id", projectId).eq("skill_id", skillId).order("version", { ascending: false });
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load releases.");
  return data;
}

export async function getSkillRelease(supabase: SupabaseClient, projectId: string, skillId: string, releaseId: string): Promise<SkillRelease> {
  [projectId, skillId, releaseId].forEach(assertReleaseUuid);
  const { data, error } = await supabase.from("skill_releases").select("*")
    .eq("project_id", projectId).eq("skill_id", skillId).eq("id", releaseId).maybeSingle();
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load release.");
  if (!data) throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "Release not found.");
  return data as SkillRelease;
}

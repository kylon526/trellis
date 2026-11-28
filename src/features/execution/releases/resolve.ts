import type { SupabaseClient } from "@supabase/supabase-js";
import { fromJSONSchema } from "zod";
import type { SkillConfig } from "@/src/features/authoring";
import { getAgentRelease, getSkillRelease } from "@/src/features/authoring/releases";
import { ReleaseError, snapshotHash } from "@/src/features/authoring/releases";
import type { AgentRelease, SkillRelease } from "@/src/features/authoring";
import type { MCPServerConfig } from "@/src/features/capabilities";
import { assertRequiredMcpHeaders, type McpRuntimeHeaders } from "@/src/infrastructure/mcp/runtime-headers";
import { SKILL_ENGINE_PROMPTS } from "../skills/runtime/prompts";

export function validateSkillRelease(release: SkillRelease) {
  const manifest = release.execution_manifest_json;
  if (release.snapshot_schema_version !== 1 || release.compiler_contract_version !== 1
    || manifest.snapshot_schema_version !== 1 || manifest.compiler_contract_version !== 1
    || release.content_hash !== snapshotHash({ source_json: release.source_json, execution_manifest_json: manifest })
    || Object.keys(SKILL_ENGINE_PROMPTS).some(key => !manifest.engine_prompts[key])
    || !manifest.effective_models?.skill || manifest.metadata.skill_id !== release.skill_id) {
    throw new ReleaseError("RELEASE_NOT_READY", 422, "This Skill release's stored execution contract is unsupported or invalid.");
  }
  for (const node of manifest.graph_topology.nodes) {
    if (node.type === "tool" && (!manifest.resolved_skills[node.id] || !manifest.effective_models.tools[node.id])) {
      throw new ReleaseError("RELEASE_NOT_READY", 422, "A captured Tool or model is missing.");
    }
    if (node.type === "mcp_node") {
      const action = manifest.mcp_actions[node.id];
      const connection = manifest.connection_definitions[String(node.data.serverId)];
      if (!action || !connection || action.connection_id !== connection.id || action.action_name !== node.data.toolName
        || connection.project_id !== release.project_id) {
        throw new ReleaseError("RELEASE_NOT_READY", 422, "A captured MCP action or Project-local connection is missing.");
      }
      // Validate both schemas before claiming a run or dispatching any action.
      // An unsupported output schema must not fail only after a side effect.
      try {
        fromJSONSchema(action.input_schema as Parameters<typeof fromJSONSchema>[0]);
        if (action.output_schema) fromJSONSchema(action.output_schema as Parameters<typeof fromJSONSchema>[0]);
      } catch {
        throw new ReleaseError("RELEASE_NOT_READY", 422, "This release's captured MCP schema is unsupported.");
      }
    }
  }
  return release;
}

export function validateAgentRelease(release: AgentRelease) {
  if (release.snapshot_schema_version !== 1 || release.snapshot_json.schema_version !== 1
    || release.content_hash !== snapshotHash(release.snapshot_json)
    || !release.snapshot_json.final_response?.system_prompt || !release.snapshot_json.final_response.user_template) {
    throw new ReleaseError("RELEASE_NOT_READY", 422, "This Agent release's stored execution contract is unsupported or invalid.");
  }
  return release;
}

export async function resolveResourceRelease(supabase: SupabaseClient, projectId: string, kind: "skill" | "agent", resourceId: string, releaseId: string) {
  const release = kind === "skill"
    ? validateSkillRelease(await getSkillRelease(supabase, projectId, resourceId, releaseId))
    : validateAgentRelease(await getAgentRelease(supabase, projectId, resourceId, releaseId));
  const agent = "snapshot_json" in release ? release : undefined;
  const skillReleases = agent
    ? await Promise.all(agent.snapshot_json.skill_bindings.map(async binding =>
      validateSkillRelease(await getSkillRelease(supabase, projectId, binding.skill_id, binding.skill_release_id))))
    : [release as SkillRelease];
  if (agent && (agent.snapshot_json.skill_tools.length !== skillReleases.length
    || agent.snapshot_json.skill_bindings.some(binding => !agent.snapshot_json.skill_tools.some(tool =>
      tool.skill_id === binding.skill_id && tool.skill_release_id === binding.skill_release_id)))) {
    throw new ReleaseError("RELEASE_NOT_READY", 422, "The Agent's frozen tool bindings are incomplete.");
  }
  const skills: SkillConfig[] = skillReleases.map(skill => ({ ...skill.source_json, compiled_manifest: skill.execution_manifest_json }));
  const manifests = Object.fromEntries(skillReleases.map(skill => [skill.skill_id, skill.execution_manifest_json]));
  // Each pinned Skill can capture a different definition of the same connection.
  const servers: MCPServerConfig[] = skillReleases.flatMap(skill =>
    Object.values(skill.execution_manifest_json.connection_definitions)
      .map(definition => ({ ...definition, health_url: definition.health_url ?? undefined, status: "Active" as const })));
  return { release, agent, skillReleases, skills, manifests, servers };
}

// Only declared runtime headers can be supplied, independently per connection.
// Never forward the request's Authorization or arbitrary incoming headers.
export function parseConnectionHeaders(value: unknown, servers: MCPServerConfig[]): Record<string, McpRuntimeHeaders> {
  if (value === undefined) value = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ReleaseError("INVALID_REQUEST", 400, "mcpHeaders must be keyed by connection ID.");
  const result: Record<string, McpRuntimeHeaders> = {};
  for (const [id, headers] of Object.entries(value)) {
    const definitions = servers.filter(server => server.id === id);
    if (!definitions.length || !headers || typeof headers !== "object" || Array.isArray(headers)) throw new ReleaseError("MCP_HEADER_OVERRIDE_FORBIDDEN", 403, "Only declared connection headers may be supplied.");
    const seen = new Set<string>();
    result[id] = {};
    for (const [name, headerValue] of Object.entries(headers)) {
      const lower = name.toLowerCase();
      const declared = definitions.flatMap(server => server.custom_header_keys)
        .find(header => header.key.toLowerCase() === lower && header.source === "runtime");
      if (!declared || seen.has(lower)) throw new ReleaseError("MCP_HEADER_OVERRIDE_FORBIDDEN", 403, "Fixed and credential headers cannot be overridden.");
      if (typeof headerValue !== "string" || /[\r\n]/.test(headerValue)) throw new ReleaseError("INVALID_REQUEST", 400, "Runtime header values must be text without line breaks.");
      seen.add(lower);
      result[id][declared.key] = headerValue;
    }
  }
  for (const server of servers) assertRequiredMcpHeaders(server, result[server.id] ?? {});
  return result;
}

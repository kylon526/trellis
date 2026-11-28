import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeSkillReleaseBindings, resolveAgentModel, type SkillConfig } from "@/src/features/authoring";
import { buildExecutiveAgentSystemPrompt, captureAgentFinalResponsePrompt, generateSafeToolName } from "@/src/features/execution/agents";
import { createAdminClient } from "@/src/infrastructure/supabase/admin";
import { assertReleaseUuid, captureModel, jsonSnapshot, mapReleaseDatabaseError, parseReleaseRequest, ReleaseError, snapshotHash, workingSource } from "./snapshot";
import type { AgentRelease, AgentReleaseSnapshot, SkillRelease, WorkingAgent } from "./types";

export function prepareAgentRelease(agent: WorkingAgent, releases: SkillRelease[]) {
  const bindings = normalizeSkillReleaseBindings(agent.skill_releases ?? [], agent.skills ?? [], true);
  const selected = bindings.map(binding => {
    const release = releases.find(release => release.id === binding.skill_release_id && release.skill_id === binding.skill_id && release.project_id === agent.project_id);
    if (!release || release.snapshot_schema_version !== 1 || release.compiler_contract_version !== 1) {
      throw new ReleaseError("RELEASE_NOT_READY", 422, "Each selected Skill needs a supported release from this Project.");
    }
    return release;
  });
  const skills: SkillConfig[] = selected.map(release => ({ ...release.source_json, compiled_manifest: release.execution_manifest_json }));
  const profile = (strategy: "fast" | "reasoning") => ({
    ...captureModel(resolveAgentModel(agent, strategy)),
    system_prompt: buildExecutiveAgentSystemPrompt(agent, strategy, skills),
  });
  const snapshot: AgentReleaseSnapshot = jsonSnapshot({
    schema_version: 1,
    source: workingSource(agent),
    skill_bindings: bindings.map((binding, ordinal) => ({ ...binding, ordinal })),
    connection_ids: [...new Set(selected.flatMap(release => Object.keys(release.execution_manifest_json.connection_definitions)))].sort(),
    model_profiles: { default: profile("reasoning"), reasoning: profile("reasoning"), fast: profile("fast") },
    final_response: captureAgentFinalResponsePrompt(agent),
    skill_tools: bindings.map((binding, index) => {
      const skill = skills[index];
      const trigger = skill.compiled_manifest!.graph_topology.nodes.find(node => node.type === "trigger");
      return { ...binding, name: generateSafeToolName(skill.name || "Skill", skill.id),
        description: skill.description || `Execute the ${skill.id} workflow.`, input_schema: trigger?.data.expected_payload ?? {} };
    }),
  });
  return { snapshot, hash: snapshotHash(snapshot) };
}

export async function createAgentRelease(supabase: SupabaseClient, actorId: string, projectId: string, agentId: string, input: unknown): Promise<AgentRelease> {
  assertReleaseUuid(projectId); assertReleaseUuid(agentId);
  const request = parseReleaseRequest(input);
  const { data, error } = await supabase.from("agents").select("*").eq("project_id", projectId).eq("id", agentId).maybeSingle();
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load the saved Agent.");
  if (!data) throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "Agent not found.");
  const agent = data as WorkingAgent;
  if (agent.draft_revision !== request.expectedRevision) throw new ReleaseError("SOURCE_REVISION_CHANGED", 409, "The Agent changed. Reload and review it before creating a release.");
  const bindings = normalizeSkillReleaseBindings(agent.skill_releases ?? [], agent.skills ?? [], true);
  const result = bindings.length ? await supabase.from("skill_releases").select("*")
    .eq("project_id", projectId).in("id", bindings.map(binding => binding.skill_release_id)) : { data: [], error: null };
  if (result.error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load pinned Skill releases.");
  const prepared = prepareAgentRelease(agent, result.data as SkillRelease[]);
  const published = await createAdminClient().rpc("create_agent_release", {
    p_project_id: projectId, p_agent_id: agentId, p_actor_id: actorId, p_expected_revision: request.expectedRevision,
    p_snapshot: prepared.snapshot, p_hash: prepared.hash, p_changelog: request.changelog, p_release_notes: request.releaseNotes,
  });
  if (published.error) mapReleaseDatabaseError(published.error);
  return published.data as AgentRelease;
}

export async function listAgentReleases(supabase: SupabaseClient, projectId: string, agentId: string) {
  assertReleaseUuid(projectId); assertReleaseUuid(agentId);
  const { data, error } = await supabase.from("agent_releases")
    .select("id,project_id,agent_id,version,source_revision,snapshot_schema_version,content_hash,created_at,created_by,changelog,release_notes")
    .eq("project_id", projectId).eq("agent_id", agentId).order("version", { ascending: false });
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load releases.");
  return data;
}

export async function getAgentRelease(supabase: SupabaseClient, projectId: string, agentId: string, releaseId: string): Promise<AgentRelease> {
  [projectId, agentId, releaseId].forEach(assertReleaseUuid);
  const { data, error } = await supabase.from("agent_releases").select("*")
    .eq("project_id", projectId).eq("agent_id", agentId).eq("id", releaseId).maybeSingle();
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load release.");
  if (!data) throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "Release not found.");
  return data as AgentRelease;
}

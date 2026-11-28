import type { SupabaseClient } from "@supabase/supabase-js";
import type { SkillConfig } from "@/src/features/authoring";
import type { MCPServerConfig } from "@/src/features/capabilities";
import { generateManifest } from "./manifest-compiler";
import { GraphValidationError } from "./graph-validation";

export async function loadLiveSkillDependencies(supabase: SupabaseClient, projectId: string) {
  const servers = await supabase.from("mcp_servers").select("*").eq("project_id", projectId);
  if (servers.error) throw new Error(`Failed to load MCP Servers: ${servers.error.message}`);
  return { projectServers: (servers.data || []) as MCPServerConfig[] };
}

// Cached manifests are authoring artifacts. Every invocation compiles the saved
// graph with the dependencies read for this request, including interrupt resume.
export function compileAssignedSkills(
  skillIds: string[], skills: SkillConfig[], servers: MCPServerConfig[]
): SkillConfig[] {
  return [...new Set(skillIds)].map(id => {
    const skill = skills.find(candidate => candidate.id === id);
    if (!skill) {
      throw new GraphValidationError(`Attached Skill ${id} is missing. Restore it or remove it from the Agent.`);
    }
    return { ...skill, compiled_manifest: generateManifest(skill, servers) };
  });
}

export async function loadLiveAgentSkills(supabase: SupabaseClient, projectId: string, skillIds: string[]) {
  const response = skillIds.length === 0 ? { data: [], error: null } : await supabase.from("skills").select("*")
    .eq("project_id", projectId).in("id", skillIds);
  if (response.error) throw new Error(`Failed to load attached Skills: ${response.error.message}`);
  const skills = (response.data || []) as SkillConfig[];
  const { projectServers } = await loadLiveSkillDependencies(supabase, projectId);
  return {
    skills: compileAssignedSkills(skillIds, skills, projectServers),
    projectServers,
  };
}

import { ResourceDeletionError } from "../errors";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OrchestrationConfig } from "@/src/features/authoring/manifest-types";
import { getNodeResourceReference, type ResourceKind, type ResourceLink, type ResourceRelationships } from "../references";
import { buildProjectHref, type ProjectSection } from "@/src/features/platform/navigation";

type NamedResource = { id: string; name: string };
type SkillReferences = NamedResource & { orchestration: OrchestrationConfig | null };

export async function loadResourceRelationships(supabase: SupabaseClient, projectId: string, kind: ResourceKind, id: string): Promise<ResourceRelationships | null> {
  const link = (resource: NamedResource, section: ProjectSection): ResourceLink => ({
    ...resource, href: buildProjectHref(projectId, section, resource.id),
  });
  const [skillsResult, agentsResult, serversResult] = await Promise.all([
    supabase.from("skills").select("id, name, orchestration").eq("project_id", projectId),
    supabase.from("agents").select("id, name, skills").eq("project_id", projectId),
    supabase.from("mcp_servers").select("id, name").eq("project_id", projectId),
  ]);
  for (const result of [skillsResult, agentsResult, serversResult]) {
    if (result.error) throw new Error("Could not load resource relationships.");
  }
  const skills = (skillsResult.data || []) as SkillReferences[];
  const servers = (serversResult.data || []) as NamedResource[];
  const resources = kind === "skill" ? skills : servers;
  if (!resources.some(resource => resource.id === id)) return null;

  const consumers = kind === "skill" ? [] : skills.filter(skill =>
    (skill.orchestration?.nodes || []).some(node => {
      const reference = getNodeResourceReference(node);
      return reference?.kind === kind && reference.id === id;
    })
  );
  const consumerIds = new Set(kind === "skill" ? [id] : consumers.map(skill => skill.id));
  const agents = (agentsResult.data || []).filter(agent =>
    Array.isArray(agent.skills) && agent.skills.some((skillId: string) => consumerIds.has(skillId))
  ).map(agent => link({ id: agent.id, name: agent.name }, "agents"));

  const dependencies = (dependencyKind: "mcp-server", available: NamedResource[], path: ProjectSection) => {
    const references = new Map<string, ResourceLink>();
    const skill = skills.find(skill => skill.id === id);
    for (const node of skill?.orchestration?.nodes || []) {
      const reference = getNodeResourceReference(node);
      if (reference?.kind !== dependencyKind) continue;
      const resource = available.find(resource => resource.id === reference.id);
      const key = reference.id || `missing-${node.id}`;
      references.set(key, resource ? link(resource, path) : {
        id: key, name: `${node.data.label || node.id}: ${reference.id || "no resource selected"}`,
        href: reference.id ? buildProjectHref(projectId, path, reference.id) : "", missing: true,
      });
    }
    return [...references.values()];
  };
  return {
    servers: kind === "skill" ? dependencies("mcp-server", servers, "mcp-servers") : [],
    skills: consumers.map(skill => link({ id: skill.id, name: skill.name }, "skills")),
    agents,
  };
}

export async function assertResourceDeletable(supabase: SupabaseClient, projectId: string, kind: ResourceKind, id: string) {
  const relationships = await loadResourceRelationships(supabase, projectId, kind, id);
  if (!relationships) throw new ResourceDeletionError(404, "Resource not found.");
  const consumers = kind === "skill" ? relationships.agents : relationships.skills;
  if (consumers.length > 0) {
    throw new ResourceDeletionError(409, "This resource is still in use. Remove references from the linked consumers before deleting it.", consumers);
  }
}

import type { SupabaseClient } from "@supabase/supabase-js";
import { assertReleaseUuid, ReleaseError } from "@/src/features/authoring/releases";
import type { AgentRelease, SkillRelease } from "@/src/features/authoring/releases";
import { getApp } from "./service";
import type { ReleaseStatus, ReleaseConsumer, ReleaseRelationships } from "./dependency-types";

export async function releaseStatus(client: SupabaseClient, projectId: string, kind: "skill" | "agent", releaseId: string) {
  [projectId, releaseId].forEach(assertReleaseUuid);
  const table = kind === "skill" ? "skill_releases" : "agent_releases", resourceTable = kind === "skill" ? "skills" : "agents";
  const { data, error } = await client.from(table).select("*").eq("project_id", projectId).eq("id", releaseId).maybeSingle();
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load release relationships.");
  if (!data) throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "Release not found.");
  const release = data as SkillRelease | AgentRelease;
  const resourceId = "skill_id" in release ? release.skill_id : release.agent_id;
  const [working, latest] = await Promise.all([
    client.from(resourceTable).select("draft_revision").eq("project_id", projectId).eq("id", resourceId).single(),
    client.from(table).select("id,version,source_revision").eq("project_id", projectId).eq(kind === "skill" ? "skill_id" : "agent_id", resourceId).order("version", { ascending: false }).limit(1).single(),
  ]);
  if (working.error || latest.error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load version availability.");
  const status: ReleaseStatus = { kind, resourceId, releaseId, name: "source_json" in release ? release.source_json.name : release.snapshot_json.source.name,
    selectedVersion: release.version, latestVersion: latest.data.version, latestReleaseId: latest.data.id,
    hasUnpublishedDraft: working.data.draft_revision > latest.data.source_revision };
  return { release, status };
}

export async function releaseRelationships(client: SupabaseClient, projectId: string, kind: "skill" | "agent", releaseId: string): Promise<ReleaseRelationships> {
  const { release, status } = await releaseStatus(client, projectId, kind, releaseId);
  const consumers: ReleaseConsumer[] = [];
  if (kind === "skill") {
    const refs = await client.from("agent_release_skills").select("agent_release_id").eq("project_id", projectId).eq("skill_release_id", releaseId);
    if (refs.error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load Agent consumers.");
    if (refs.data.length) {
      const agents = await client.from("agent_releases").select("*").eq("project_id", projectId).in("id", refs.data.map(row => row.agent_release_id));
      if (agents.error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load Agent consumers.");
      consumers.push(...(agents.data as AgentRelease[]).map(row => ({ kind: "agent" as const, resourceId: row.agent_id, releaseId: row.id, version: row.version, name: row.snapshot_json.source.name })));
    }
  }
  const refs = await client.from(kind === "skill" ? "app_release_skills" : "app_release_agents").select("app_release_id").eq("project_id", projectId).eq(kind === "skill" ? "skill_release_id" : "agent_release_id", releaseId);
  if (refs.error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load App consumers.");
  if (refs.data.length) {
    const apps = await client.from("app_releases").select("id,app_id,version").eq("project_id", projectId).in("id", refs.data.map(row => row.app_release_id));
    if (apps.error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load App consumers.");
    const names = await client.from("apps").select("id,name").eq("project_id", projectId).in("id", [...new Set(apps.data.map(row => row.app_id))]);
    if (names.error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load App consumers.");
    consumers.push(...apps.data.map(row => ({ kind: "app" as const, resourceId: row.app_id, releaseId: row.id, version: row.version, name: names.data.find(app => app.id === row.app_id)?.name ?? "App" })));
  }
  const dependencies = "snapshot_json" in release
    ? await Promise.all(release.snapshot_json.skill_bindings.map(async binding => (await releaseStatus(client, projectId, "skill", binding.skill_release_id)).status)) : [];
  return { selected: status, dependencies, consumers };
}

export async function appDependencies(client: SupabaseClient, projectId: string, appId: string) {
  const app = await getApp(client, projectId, appId);
  return Promise.all(app.composition_json.entry_points.map(async point => ({
    entryPointId: point.id, ...await releaseRelationships(client, projectId, point.kind, point.release_id),
  })));
}

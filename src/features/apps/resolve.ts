import type { SupabaseClient } from "@supabase/supabase-js";
import { assertReleaseUuid, ReleaseError, snapshotHash } from "@/src/features/authoring/releases";
import { resolveResourceRelease } from "@/src/features/execution/releases/resolve";
import { parseComposition } from "./composition";
import type { AppEntryPoint, AppManifest, AppRecord, AppRelease } from "./types";

export async function resolveEntryPoint(client: SupabaseClient, projectId: string, point: AppEntryPoint) {
  const table = point.kind === "skill" ? "skill_releases" : "agent_releases";
  const column = point.kind === "skill" ? "skill_id" : "agent_id";
  const { data, error } = await client.from(table).select(column).eq("project_id", projectId).eq("id", point.release_id).maybeSingle();
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load the selected resource release.");
  if (!data) throw new ReleaseError("RELEASE_NOT_READY", 422, "Select an existing release in this Project.");
  const resourceId = (data as unknown as Record<string, string>)[column];
  return { resourceId, resolved: await resolveResourceRelease(client, projectId, point.kind, resourceId, point.release_id) };
}

export async function prepareAppManifest(client: SupabaseClient, app: AppRecord): Promise<AppManifest> {
  const composition = parseComposition(app.composition_json);
  const resolved = await Promise.all(composition.entry_points.map(point => resolveEntryPoint(client, app.project_id, point)));
  const sorted = (ids: string[]) => [...new Set(ids)].sort();
  return {
    schema_version: 1, project_id: app.project_id, app_id: app.id,
    source_composition_revision: app.composition_revision, entry_points: composition.entry_points,
    dependencies: {
      agent_release_ids: sorted(resolved.flatMap(({ resolved }) => resolved.agent ? [resolved.agent.id] : [])),
      skill_release_ids: sorted(resolved.flatMap(({ resolved }) => resolved.skillReleases.map(skill => skill.id))),
      connection_ids: sorted(resolved.flatMap(({ resolved }) => resolved.servers.map(server => server.id))),
    },
  };
}

export async function getAppRelease(client: SupabaseClient, app: AppRecord, releaseId: string): Promise<AppRelease> {
  assertReleaseUuid(releaseId);
  const { data, error } = await client.from("app_releases").select("*").eq("project_id", app.project_id).eq("app_id", app.id).eq("id", releaseId).maybeSingle();
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load App release.");
  if (!data) throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "App release not found.");
  const release = data as AppRelease;
  if (release.manifest_schema_version !== 1 || release.manifest_json.schema_version !== 1
    || release.manifest_json.project_id !== app.project_id || release.manifest_json.app_id !== app.id
    || release.source_composition_revision !== release.manifest_json.source_composition_revision
    || snapshotHash(release.manifest_json) !== release.content_hash) {
    throw new ReleaseError("RELEASE_NOT_READY", 422, "The stored App manifest is invalid or unsupported.");
  }
  return release;
}

export async function resolveAppTarget(client: SupabaseClient, app: AppRecord, entryPointId: string, releaseId?: string) {
  const release = releaseId ? await getAppRelease(client, app, releaseId) : undefined;
  const manifest = await prepareAppManifest(client, release ? {
    ...app, composition_revision: release.source_composition_revision, composition_json: { entry_points: release.manifest_json.entry_points },
  } : app);
  if (release && snapshotHash(manifest) !== release.content_hash) throw new ReleaseError("RELEASE_NOT_READY", 422, "The frozen App dependency closure does not match its manifest.");
  if (!manifest.entry_points.length) throw new ReleaseError("APP_EMPTY", 400, "This App has no callable resources. Add a released Skill or Agent to its composition.");
  const point = manifest.entry_points.find(point => point.id === entryPointId);
  if (!point) throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "App entry point not found.");
  const { resolved, resourceId } = await resolveEntryPoint(client, app.project_id, point);
  return { app, release, manifest, point, resolved, resourceId, hash: snapshotHash(manifest) };
}

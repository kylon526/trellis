import type { SupabaseClient } from "@supabase/supabase-js";
import { assertReleaseUuid, ReleaseError } from "@/src/features/authoring/releases";
import { createAdminClient } from "@/src/infrastructure/supabase/admin";
import { fetchAllPages } from "@/src/infrastructure/supabase/pagination";
import { getApp, newAppToken, APP_KEY_COLUMNS } from "./service";
import type { AppKey, AppManifest, AppReleaseLifecycle, KeyInventory } from "./types";

export async function listAppKeys(client: SupabaseClient, projectId: string, appId: string) {
  await getApp(client, projectId, appId);
  const admin = createAdminClient();
  const { data } = await fetchAllPages((from, to) => admin.from("app_api_keys").select(APP_KEY_COLUMNS).eq("project_id", projectId).eq("app_id", appId)
    .order("created_at").order("id").range(from, to));
  if (!data) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load App access.");
  return data as AppKey[];
}

/** All Apps in a project, their releases with lifecycle status, and every key issued for them. */
export async function listProjectKeys(client: SupabaseClient, projectId: string): Promise<KeyInventory> {
  assertReleaseUuid(projectId);
  // The author's own client proves project ownership before the admin client reads key metadata.
  const project = await client.from("projects").select("id").eq("id", projectId).maybeSingle();
  if (project.error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load the project.");
  if (!project.data) throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "Project not found.");
  // Revoked and expired keys are retained, so every query reads all pages rather than the first `max_rows`.
  const admin = createAdminClient();
  const [apps, releases, lifecycles, keys] = await Promise.all([
    fetchAllPages((from, to) => client.from("apps").select("id,name").eq("project_id", projectId).order("name").order("id").range(from, to)),
    fetchAllPages((from, to) => client.from("app_releases").select("id,app_id,version,manifest_json").eq("project_id", projectId)
      .order("version", { ascending: false }).order("id").range(from, to)),
    fetchAllPages((from, to) => client.from("app_release_lifecycle").select("app_release_id,status,retire_at").eq("project_id", projectId)
      .order("app_release_id").range(from, to)),
    fetchAllPages((from, to) => admin.from("app_api_keys").select(APP_KEY_COLUMNS).eq("project_id", projectId)
      .order("created_at", { ascending: false }).order("id").range(from, to)),
  ]);
  if (!apps.data || !releases.data || !lifecycles.data || !keys.data) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load keys.");
  const now = Date.now();
  const status = new Map((lifecycles.data as Pick<AppReleaseLifecycle, "app_release_id" | "status" | "retire_at">[]).map(row =>
    [row.app_release_id, row.status === "retiring" && row.retire_at && new Date(row.retire_at).getTime() <= now ? "retired" as const : row.status]));
  const byApp = new Map<string, KeyInventory["apps"][number]["releases"]>();
  for (const release of releases.data as { id: string; app_id: string; version: number; manifest_json: AppManifest }[]) {
    const list = byApp.get(release.app_id) ?? [];
    list.push({ id: release.id, version: release.version, entry_points: release.manifest_json.entry_points.map(({ id, kind }) => ({ id, kind })), status: status.get(release.id) ?? "published" });
    byApp.set(release.app_id, list);
  }
  return {
    apps: (apps.data as { id: string; name: string }[]).map(app => ({ id: app.id, name: app.name, releases: byApp.get(app.id) ?? [] })),
    keys: keys.data as AppKey[],
  };
}

/** Keys are never replaced in place: authors revoke a key and issue a new one. */
export async function revokeAppKey(actorId: string, projectId: string, appId: string, keyId: string) {
  [projectId, appId, keyId].forEach(assertReleaseUuid);
  const { data, error } = await createAdminClient().rpc("change_app_key", {
    p_actor_id: actorId, p_project_id: projectId, p_app_id: appId, p_key_id: keyId,
    p_action: "revoke", p_hash: null, p_prefix: null,
  });
  if (error) {
    if (error.code === "P0002") throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "App credential not found.");
    throw new ReleaseError("INTERNAL_ERROR", 500, "Could not revoke the App credential.");
  }
  return { key: data as AppKey };
}

export async function issuePreviewKey(client: SupabaseClient, actorId: string, projectId: string, appId: string) {
  await getApp(client, projectId, appId);
  const secret = newAppToken();
  const { data, error } = await createAdminClient().rpc("issue_app_preview_key", {
    p_actor_id: actorId, p_project_id: projectId, p_app_id: appId,
    p_hash: secret.hash, p_prefix: secret.prefix,
  });
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not issue preview access.");
  return { key: data as AppKey, credential: secret.token };
}

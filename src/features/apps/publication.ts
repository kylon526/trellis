import type { SupabaseClient } from "@supabase/supabase-js";
import { ReleaseError, snapshotHash } from "@/src/features/authoring/releases";
import { parseReleaseRequest, mapReleaseDatabaseError } from "@/src/features/authoring/releases/snapshot";
import { createAdminClient } from "@/src/infrastructure/supabase/admin";
import { getApp, newAppToken } from "./service";
import { getAppRelease, prepareAppManifest } from "./resolve";
import { mapLifecycleDatabaseError } from "./lifecycle";
import type { AppKey, AppRelease } from "./types";

export async function publishApp(client: SupabaseClient, actorId: string, projectId: string, appId: string, value: unknown) {
  const request = parseReleaseRequest(value);
  const app = await getApp(client, projectId, appId);
  if (app.composition_revision !== request.expectedRevision) throw new ReleaseError("SOURCE_REVISION_CHANGED", 409, "The App changed. Reload and review its composition before publishing.");
  const manifest = await prepareAppManifest(client, app);
  if (!manifest.entry_points.length) throw new ReleaseError("RELEASE_NOT_READY", 422, "Add at least one entry point before publishing.");
  const { data, error } = await createAdminClient().rpc("create_app_release", {
    p_actor_id: actorId, p_project_id: projectId, p_app_id: appId, p_expected_revision: request.expectedRevision,
    p_manifest: manifest, p_hash: snapshotHash(manifest), p_changelog: request.changelog, p_release_notes: request.releaseNotes,
  });
  if (error) mapReleaseDatabaseError(error);
  return data as AppRelease;
}

export async function listAppReleases(client: SupabaseClient, projectId: string, appId: string) {
  await getApp(client, projectId, appId);
  const { data, error } = await client.from("app_releases").select("*").eq("project_id", projectId).eq("app_id", appId).order("version", { ascending: false });
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load App releases.");
  return data as AppRelease[];
}

export async function issueProductionKey(client: SupabaseClient, actorId: string, projectId: string, appId: string, releaseId: string, value: unknown) {
  const app = await getApp(client, projectId, appId);
  const release = await getAppRelease(client, app, releaseId);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ReleaseError("INVALID_REQUEST", 400, "Supply a key label and entry-point grants.");
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some(key => !["label", "allowedEntryPointIds", "expiresAt"].includes(key))
    || typeof body.label !== "string" || !body.label.trim() || body.label.length > 200
    || !Array.isArray(body.allowedEntryPointIds) || !body.allowedEntryPointIds.length || body.allowedEntryPointIds.length > 100
    || body.allowedEntryPointIds.some(id => typeof id !== "string") || new Set(body.allowedEntryPointIds).size !== body.allowedEntryPointIds.length) {
    throw new ReleaseError("INVALID_REQUEST", 400, "Choose a key label and a non-empty, unique list of permitted entry points.");
  }
  const expiresAt = body.expiresAt ?? null;
  if (expiresAt !== null && (typeof expiresAt !== "string" || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(expiresAt) || !Number.isFinite(Date.parse(expiresAt)))) {
    throw new ReleaseError("INVALID_REQUEST", 400, "Key expiry must be an ISO timestamp with an explicit timezone, or null for no expiry.");
  }
  if (expiresAt !== null && Date.parse(expiresAt) <= Date.now()) throw new ReleaseError("INVALID_REQUEST", 400, "A key expiry must be in the future.");
  const allowed = body.allowedEntryPointIds as string[];
  if (allowed.some(id => !release.manifest_json.entry_points.some(point => point.id === id))) {
    throw new ReleaseError("ENTRY_POINT_FORBIDDEN", 403, "Keys can grant only entry points in the selected frozen release.");
  }
  const secret = newAppToken();
  const { data, error } = await createAdminClient().rpc("issue_app_production_key", {
    p_actor_id: actorId, p_project_id: projectId, p_app_id: appId, p_release_id: releaseId,
    p_label: body.label.trim(), p_allowed: allowed, p_hash: secret.hash, p_prefix: secret.prefix,
    p_expires_at: expiresAt === null ? null : new Date(expiresAt).toISOString(),
  });
  if (error) {
    if (error.code === "P2022") throw new ReleaseError("ENTRY_POINT_FORBIDDEN", 403, "The selected grants are not entry points in this release.");
    if (["P2025", "P2026", "P2027", "P2031"].includes(error.code)) mapLifecycleDatabaseError(error, "This release is retiring. Issuing new production keys is blocked; cancel retirement to reopen issuance.");
    mapReleaseDatabaseError(error);
  }
  return { key: data as AppKey, credential: secret.token };
}

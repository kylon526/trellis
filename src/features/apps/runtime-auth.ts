import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";
import { createAdminClient } from "@/src/infrastructure/supabase/admin";
import { assertReleaseUuid, ReleaseError } from "@/src/features/authoring/releases";
import { hashAppToken } from "./service";
import type { AppKey, AppRecord } from "./types";

export type AuthorizedAppAccess = {
  app: AppRecord; supabase: SupabaseClient; actorId: string; principal: string;
  requireTrustedOrigin: boolean; actorType: "user" | "api_key"; keyId?: string; keyHash?: string;
  /** The exact App release the request targets; absent for preview. */
  releaseId?: string;
};

const RELEASE_VERSION = /^v([1-9][0-9]{0,14})$/;

/** Rejects a release path segment that is neither a version such as `v2` nor a release ID. */
function assertReleaseRef(releaseRef: string) {
  if (!RELEASE_VERSION.test(releaseRef)) assertReleaseUuid(releaseRef);
}

/** The release ID a path segment names within one App, or null when that version does not exist. */
async function resolveReleaseRef(client: SupabaseClient, projectId: string, appId: string, releaseRef: string) {
  const version = RELEASE_VERSION.exec(releaseRef)?.[1];
  if (!version) return releaseRef;
  const { data, error } = await client.from("app_releases").select("id").eq("project_id", projectId).eq("app_id", appId).eq("version", Number(version)).maybeSingle();
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load App release.");
  return (data as { id: string } | null)?.id ?? null;
}

/**
 * Authorizes an App run. `releaseRef` names a production release by version
 * (`v2`) or release ID; keys stay bound to the exact release it resolves to.
 */
export async function authorizeAppRun(req: Request, appId: string, releaseRef?: string, entryPointId?: string): Promise<AuthorizedAppAccess | { response: NextResponse }> {
  assertReleaseUuid(appId);
  if (releaseRef) assertReleaseRef(releaseRef);
  if (entryPointId !== undefined && !/^[a-z][a-z0-9-]{0,62}$/.test(entryPointId)) throw new ReleaseError("INVALID_REQUEST", 400, "Invalid entry point alias.");
  if (req.headers.has("authorization")) {
    const token = /^Bearer\s+(trl_[A-Za-z0-9_-]{43})$/i.exec(req.headers.get("authorization")!.trim())?.[1];
    if (!token) throw new ReleaseError("INVALID_API_KEY", 401, "Supply a valid App bearer credential.");
    const supabase = createAdminClient();
    const keyHash = hashAppToken(token);
    const { data: keyData, error: keyError } = await supabase.from("app_api_keys").select("id,project_id,app_id,kind,app_release_id,allowed_entry_point_ids,revoked_at,expires_at").eq("token_hash", keyHash).maybeSingle();
    if (keyError) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not authorize App access.");
    const key = keyData as AppKey | null;
    if (!key || key.revoked_at || (key.expires_at && new Date(key.expires_at).getTime() <= Date.now())) {
      throw new ReleaseError("INVALID_API_KEY", 401, "The App credential is invalid, expired, or revoked.");
    }
    const mismatch = () => new ReleaseError("KEY_TARGET_MISMATCH", 403, "This credential is bound to another App or release.");
    if (key.app_id !== appId) throw mismatch();
    // Versions resolve only within the key's own App, so a key cannot probe other Apps' releases.
    const releaseId = releaseRef ? await resolveReleaseRef(supabase, key.project_id, appId, releaseRef) : undefined;
    if (releaseId === null || key.app_release_id !== (releaseId ?? null) || key.kind !== (releaseRef ? "production" : "preview")) throw mismatch();
    if (releaseId && (!entryPointId || !key.allowed_entry_point_ids.includes(entryPointId))) throw new ReleaseError("ENTRY_POINT_FORBIDDEN", 403, "This credential does not grant the selected entry point.");
    // Use server privileges only after validating the key's exact target scope.
    const { data: app, error } = await supabase.from("apps").select("*").eq("id", appId).eq("project_id", key.project_id).maybeSingle();
    if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load App.");
    if (!app) throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "App not found.");
    const { data: project } = await supabase.from("projects").select("organization_id").eq("id", key.project_id).single();
    const { data: organization } = project ? await supabase.from("organizations").select("owner_user_id").eq("id", project.organization_id).single() : { data: null };
    if (!organization) throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "App owner not found.");
    return { app: app as AppRecord, supabase, actorId: organization.owner_user_id, principal: `api_key:${key.id}`,
      requireTrustedOrigin: false, actorType: "api_key", keyId: key.id, keyHash, releaseId };
  }
  const auth = await requireAuthenticatedSupabase();
  if ("response" in auth) return { response: auth.response! };
  const { data, error } = await auth.supabase.from("apps").select("*").eq("id", appId).maybeSingle();
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load App.");
  if (!data) throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "App not found.");
  const app = data as AppRecord;
  const releaseId = releaseRef ? await resolveReleaseRef(auth.supabase, app.project_id, appId, releaseRef) : undefined;
  if (releaseId === null) throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "App release not found.");
  return { app, supabase: auth.supabase, actorId: auth.user.id,
    principal: `user:${auth.user.id}`, requireTrustedOrigin: true, actorType: "user", releaseId };
}

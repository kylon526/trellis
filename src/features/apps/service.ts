import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertReleaseUuid, ReleaseError } from "@/src/features/authoring/releases";
import { mapReleaseDatabaseError } from "@/src/features/authoring/releases/snapshot";
import { createAdminClient } from "@/src/infrastructure/supabase/admin";
import { parseComposition } from "./composition";
import type { AppRecord } from "./types";

export const APP_KEY_COLUMNS = "id,project_id,app_id,kind,app_release_id,label,display_prefix,allowed_entry_point_ids,generation,revoked_at,expires_at,created_at";
export function newAppToken() {
  const token = `trl_${randomBytes(32).toString("base64url")}`;
  return { token, hash: hashAppToken(token), prefix: token.slice(0, 12) };
}
export function hashAppToken(token: string) { return createHash("sha256").update(token).digest("hex"); }

export async function getApp(client: SupabaseClient, projectId: string, appId: string): Promise<AppRecord> {
  [projectId, appId].forEach(assertReleaseUuid);
  const { data, error } = await client.from("apps").select("*").eq("project_id", projectId).eq("id", appId).maybeSingle();
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load the App.");
  if (!data) throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "App not found.");
  return data as AppRecord;
}

function parseIdentity(value: unknown, editing = false) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ReleaseError("INVALID_REQUEST", 400, "Supply an App name and description.");
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some(key => !(editing ? ["name", "description", "composition", "expectedRevision"] : ["name", "description"]).includes(key))
    || typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 200
    || (body.description !== undefined && (typeof body.description !== "string" || body.description.length > 20000))) {
    throw new ReleaseError("INVALID_REQUEST", 400, "Supply a name of 1–200 characters and a text description.");
  }
  return { body, name: body.name.trim(), description: (body.description as string | undefined) ?? "" };
}

export async function createApp(actorId: string, projectId: string, value: unknown) {
  assertReleaseUuid(projectId);
  const { name, description } = parseIdentity(value);
  const credential = newAppToken();
  const { data, error } = await createAdminClient().rpc("create_app", {
    p_actor_id: actorId, p_project_id: projectId, p_name: name, p_description: description,
    p_token_hash: credential.hash, p_prefix: credential.prefix,
  });
  if (error) mapReleaseDatabaseError(error);
  return { app: data as AppRecord, previewCredential: credential.token,
    previewUrl: `/api/apps/${(data as AppRecord).id}/preview/{entryPointId}/run` };
}

export async function updateApp(actorId: string, projectId: string, appId: string, value: unknown) {
  [projectId, appId].forEach(assertReleaseUuid);
  const { body, name, description } = parseIdentity(value, true);
  if (!Number.isSafeInteger(body.expectedRevision) || Number(body.expectedRevision) < 1) throw new ReleaseError("INVALID_REQUEST", 400, "Supply expectedRevision.");
  const composition = parseComposition(body.composition);
  const { data, error } = await createAdminClient().rpc("save_app_composition", {
    p_actor_id: actorId, p_project_id: projectId, p_app_id: appId,
    p_expected_revision: body.expectedRevision, p_name: name, p_description: description, p_composition: composition,
  });
  if (error) mapReleaseDatabaseError(error);
  return data as AppRecord;
}

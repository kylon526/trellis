import type { SupabaseClient } from "@supabase/supabase-js";
import { ReleaseError } from "@/src/features/authoring/releases";
import { createAdminClient } from "@/src/infrastructure/supabase/admin";
import type { AppReleaseLifecycle } from "./types";
import { getApp } from "./service";
import { getAppRelease } from "./resolve";
import { canonicalTimeZone, zonedDeadlineToInstant } from "./retirement";

/** Maps release lifecycle and key-issuance database errors to API errors. */
export function mapLifecycleDatabaseError(error: { code: string }, retiringMessage = "This release is retiring. New production keys are blocked; cancel retirement to reopen issuance."): never {
  if (error.code === "P0002" || error.code === "42501") throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "App release not found.");
  if (error.code === "P2025") throw new ReleaseError("RELEASE_NOT_READY", 422, "App release lifecycle metadata is missing.");
  if (error.code === "P2026") throw new ReleaseError("APP_RELEASE_RETIRED", 409, "This release is retired. Retirement is final; its details remain available for inspection.");
  if (error.code === "P2027") throw new ReleaseError("APP_RELEASE_RETIRING", 409, retiringMessage);
  if (error.code === "P2028") throw new ReleaseError("RETIREMENT_DEADLINE_REQUIRED", 422, "This release has active production keys. Choose a future retirement date, time, and timezone.");
  if (error.code === "P2029") throw new ReleaseError("RETIREMENT_DEADLINE_INVALID", 422, "The retirement deadline must be in the future.");
  if (error.code === "P2030") throw new ReleaseError("APP_RELEASE_NOT_RETIRING", 409, "This release is not retiring.");
  if (error.code === "P2031") throw new ReleaseError("INVALID_REQUEST", 400, "A key expiry must be in the future.");
  throw new ReleaseError("INTERNAL_ERROR", 500, "Could not update the App release lifecycle.");
}

/** Current lifecycle and active key count; settles a retirement that is already due. */
export async function getAppLifecycle(client: SupabaseClient, actorId: string, projectId: string, appId: string, releaseId: string) {
  await getAppRelease(client, await getApp(client, projectId, appId), releaseId);
  const { data, error } = await createAdminClient().rpc("read_app_release_lifecycle", {
    p_actor_id: actorId, p_project_id: projectId, p_app_id: appId, p_release_id: releaseId,
  });
  if (error) mapLifecycleDatabaseError(error);
  return data as AppReleaseLifecycle;
}

/** HTTP preflight; the run claim repeats this check under lock. */
export async function assertAppReleaseAvailable(client: SupabaseClient, projectId: string, appId: string, releaseId: string) {
  const { data, error } = await client.from("app_release_lifecycle").select("status,retire_at").eq("project_id", projectId).eq("app_id", appId).eq("app_release_id", releaseId).maybeSingle();
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load App release lifecycle.");
  if (!data) throw new ReleaseError("RELEASE_NOT_READY", 422, "App release lifecycle metadata is missing.");
  const lifecycle = data as Pick<AppReleaseLifecycle, "status" | "retire_at">;
  if (lifecycle.status === "retired" || (lifecycle.status === "retiring" && lifecycle.retire_at && new Date(lifecycle.retire_at).getTime() <= Date.now())) {
    throw new ReleaseError("APP_RELEASE_RETIRED", 410, "This App release is retired. Select another release; retained release details remain available for inspection.");
  }
}

/**
 * Starts retirement. `{deadline: null}` (or `{}`) retires immediately and is only
 * accepted without active keys; otherwise `{deadline: {date, time, timeZone}}`
 * schedules a future deadline and blocks new key issuance at once.
 */
export async function retireAppRelease(client: SupabaseClient, actorId: string, projectId: string, appId: string, releaseId: string, value: unknown) {
  await getAppRelease(client, await getApp(client, projectId, appId), releaseId);
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => key !== "deadline")) {
    throw new ReleaseError("INVALID_REQUEST", 400, "Supply only a retirement deadline, or none to retire immediately.");
  }
  const deadline = (value as { deadline?: unknown }).deadline;
  let retireAt: string | null = null, timeZone: string | null = null;
  if (deadline !== undefined && deadline !== null) {
    const input = deadline as Record<string, unknown>;
    if (typeof deadline !== "object" || Array.isArray(deadline) || Object.keys(input).some(key => !["date", "time", "timeZone"].includes(key))
      || typeof input.date !== "string" || typeof input.time !== "string" || typeof input.timeZone !== "string") {
      throw new ReleaseError("INVALID_REQUEST", 400, "A retirement deadline needs a date (YYYY-MM-DD), time (HH:MM), and IANA timezone.");
    }
    timeZone = canonicalTimeZone(input.timeZone);
    if (!timeZone) throw new ReleaseError("INVALID_REQUEST", 400, "Choose a valid IANA timezone for the retirement deadline.");
    const instant = zonedDeadlineToInstant({ date: input.date, time: input.time, timeZone });
    if (!instant) throw new ReleaseError("INVALID_REQUEST", 400, "That date and time does not exist in the selected timezone.");
    if (instant.getTime() <= Date.now()) throw new ReleaseError("RETIREMENT_DEADLINE_INVALID", 422, "The retirement deadline must be in the future.");
    retireAt = instant.toISOString();
  }
  const { data, error } = await createAdminClient().rpc("retire_app_release", {
    p_actor_id: actorId, p_project_id: projectId, p_app_id: appId, p_release_id: releaseId,
    p_retire_at: retireAt, p_time_zone: timeZone,
  });
  if (error) mapLifecycleDatabaseError(error, "This release is already retiring. Cancel retirement before choosing a different deadline.");
  return data as AppReleaseLifecycle;
}

/** Cancels a retirement before it completes, reopening key issuance. */
export async function cancelAppReleaseRetirement(client: SupabaseClient, actorId: string, projectId: string, appId: string, releaseId: string) {
  await getAppRelease(client, await getApp(client, projectId, appId), releaseId);
  const { data, error } = await createAdminClient().rpc("cancel_app_release_retirement", {
    p_actor_id: actorId, p_project_id: projectId, p_app_id: appId, p_release_id: releaseId,
  });
  if (error) mapLifecycleDatabaseError(error);
  const lifecycle = data as AppReleaseLifecycle;
  if (lifecycle.status === "retired") throw new ReleaseError("APP_RELEASE_RETIRED", 409, "Retirement already completed and cannot be cancelled.");
  return lifecycle;
}

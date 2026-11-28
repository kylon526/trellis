import { createAdminClient } from "@/src/infrastructure/supabase/admin";
import { ReleaseError } from "@/src/features/authoring/releases";
import type { ReleaseRunClaim } from "@/src/features/execution/releases/context";
import type { parseReleaseRunRequest } from "@/src/features/execution/releases/request";
import type { resolveAppTarget } from "./resolve";

export type AppRuntimeAccess = {
  actorId: string; principal: string; keyId?: string; keyHash?: string;
};
export async function claimAppRun(access: AppRuntimeAccess, target: Awaited<ReturnType<typeof resolveAppTarget>>, body: ReturnType<typeof parseReleaseRunRequest>): Promise<ReleaseRunClaim> {
  const { data, error } = await createAdminClient().rpc("claim_app_run", {
    p_actor_id: access.actorId, p_principal: access.principal, p_key_id: access.keyId ?? null, p_key_hash: access.keyHash ?? null,
    p_project_id: target.app.project_id, p_app_id: target.app.id, p_app_release_id: target.release?.id ?? null,
    p_revision: target.manifest.source_composition_revision, p_entry_point: target.point.id,
    p_kind: target.point.kind, p_resource_release_id: target.point.release_id,
    p_profile: body.profile, p_hash: target.hash, p_thread_id: body.threadId,
    p_resume_run_id: body.resume?.runId ?? null, p_interrupt_id: body.resume?.interruptId ?? null,
  });
  if (error) {
    if (error.code === "P2024") throw new ReleaseError("APP_RELEASE_RETIRED", 410, "This App release is retired and cannot start or resume execution.");
    if (error.code === "P2025") throw new ReleaseError("RELEASE_NOT_READY", 422, "App release availability metadata is missing.");
    if (error.code === "P2020") throw new ReleaseError("PREVIEW_COMPOSITION_CHANGED", 409, "The App composition changed. Start a new thread.");
    if (error.code === "P2010") throw new ReleaseError("RUNTIME_TARGET_MISMATCH", 409, "The App target or model profile changed. Start a new thread.");
    if (error.code === "P2011") throw new ReleaseError("RUN_IN_PROGRESS", 409, "This conversation has a run in progress.");
    if (error.code === "P2012") throw new ReleaseError("INTERRUPT_NOT_PENDING", 409, "This interrupt is not pending in the selected conversation.");
    if (error.code === "P2021") throw new ReleaseError("INVALID_API_KEY", 401, "The App credential is invalid, expired, or revoked.");
    if (error.code === "P2022") throw new ReleaseError("ENTRY_POINT_FORBIDDEN", 403, "This credential cannot invoke the selected App entry point.");
    if (error.code === "P0002") throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "App target not found.");
    throw new ReleaseError("INTERNAL_ERROR", 500, "Could not bind the App conversation.");
  }
  return { ...data as ReleaseRunClaim, contextTable: "app_runtime_contexts" };
}

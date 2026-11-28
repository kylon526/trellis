import { createAdminClient } from "@/src/infrastructure/supabase/admin";
import { ReleaseError } from "@/src/features/authoring/releases";
import type { SkillInterruptPayload } from "../agents/runtime/agent-executor";

export type ReleaseRunClaim = { id: string; runId: string; threadId: string; interrupt: SkillInterruptPayload | null; contextTable?: "runtime_contexts" | "app_runtime_contexts" };
export async function claimReleaseRun(input: {
  actorId: string; projectId: string; threadId: string; kind: "skill" | "agent";
  releaseId: string; profile: string; hash: string; resume?: { runId: string; interruptId: string; data: unknown };
}): Promise<ReleaseRunClaim> {
  const { data, error } = await createAdminClient().rpc("claim_resource_release_run", {
    p_actor_id: input.actorId, p_project_id: input.projectId, p_thread_id: input.threadId,
    p_kind: input.kind, p_release_id: input.releaseId, p_profile: input.profile, p_hash: input.hash,
    p_resume_run_id: input.resume?.runId ?? null, p_interrupt_id: input.resume?.interruptId ?? null,
  });
  if (error) {
    if (error.code === "P2010") throw new ReleaseError("RUNTIME_TARGET_MISMATCH", 409, "The tested version or model profile changed. Start a new conversation.");
    if (error.code === "P2011") throw new ReleaseError("RUN_IN_PROGRESS", 409, "This conversation has a run in progress. Wait for it or start a new conversation.");
    if (error.code === "P2012") throw new ReleaseError("INTERRUPT_NOT_PENDING", 409, "This interrupt is not pending in the selected conversation.");
    if (error.code === "P0002") throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "Resource not found.");
    throw new ReleaseError("INTERNAL_ERROR", 500, "Could not bind the release conversation.");
  }
  return data as ReleaseRunClaim;
}

export async function finishReleaseRun(claim: ReleaseRunClaim, pending?: { id: string; interrupt: SkillInterruptPayload }) {
  // Store only checkpoint identity, never caller-supplied state or header values.
  const { error, data } = await createAdminClient().from(claim.contextTable ?? "runtime_contexts").update({
    active_run_id: null, pending_run_id: pending ? claim.runId : null,
    pending_interrupt_id: pending?.id ?? null,
    pending_interrupt: pending ? {
      skillId: pending.interrupt.skillId, skillName: pending.interrupt.skillName,
      skillThreadId: pending.interrupt.skillThreadId, node: pending.interrupt.node,
    } : null,
  }).eq("id", claim.id).eq("active_run_id", claim.runId).select("id").single();
  if (error || !data) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not finalize the release conversation. Start a new conversation before retrying.");
}

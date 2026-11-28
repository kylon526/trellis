import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";
import { enforceRequestPolicy } from "@/src/infrastructure/security/request-policy";
import { getRequestId } from "@/src/infrastructure/activity-log";
import { ReleaseError } from "@/src/features/authoring/releases";
import { toReleaseErrorResponse } from "@/src/features/authoring/releases";
import { CapabilityServiceError } from "@/src/features/capabilities";
import { isMissingMcpHeadersError, toMcpErrorPayload } from "@/src/infrastructure/mcp/runtime-headers";
import { finalizeExecutionLineage, startExecutionLineage } from "@/src/infrastructure/persistence/execution-lineage";
import { createFileExportHandler } from "../skills";
import { executeReleasedTarget } from "./execute";
import { createAgentSseReporter, createManifestSseReporter } from "../streaming";
import { claimReleaseRun, finishReleaseRun } from "./context";
import { parseConnectionHeaders, resolveResourceRelease } from "./resolve";
import { assertReleasedSkillInput, parseReleaseRunRequest } from "./request";

export async function runResourceRelease(req: Request, target: { projectId: string; kind: "skill" | "agent"; resourceId: string; releaseId: string }) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;
    const denied = enforceRequestPolicy(req, { key: "resource-releases:run", userId: auth.user.id, maxRequests: 20, windowMs: 60_000 });
    if (denied) return denied;
    const body = parseReleaseRunRequest(await req.json(), target.kind);
    const resolved = await resolveResourceRelease(auth.supabase, target.projectId, target.kind, target.resourceId, target.releaseId);
    if (target.kind === "skill") assertReleasedSkillInput(resolved.skillReleases[0].execution_manifest_json, body);
    const connectionHeaders = parseConnectionHeaders(body.mcpHeaders, resolved.servers);
    if (resolved.agent && !resolved.agent.snapshot_json.model_profiles[body.profile]) throw new ReleaseError("RELEASE_NOT_READY", 422, "This release does not contain that model profile.");
    const claim = await claimReleaseRun({ actorId: auth.user.id, ...target, threadId: body.threadId,
      profile: body.profile, hash: resolved.release.content_hash, resume: body.resume });
    const encoder = new TextEncoder();
    const selectedTarget = { mode: "release", kind: target.kind, resourceId: target.resourceId,
      releaseId: target.releaseId, version: resolved.release.version, modelProfile: body.profile };
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (event: Record<string, unknown>) => controller.enqueue(encoder.encode(`data: ${JSON.stringify({ ...event, runId: claim.runId, target: selectedTarget })}\n\n`));
        let finalized = false;
        let status: "completed" | "interrupted" | "failed" = "failed";
        let lineage: Awaited<ReturnType<typeof startExecutionLineage>> | undefined;
        try {
          lineage = await startExecutionLineage({ actorId: auth.user.id, actorType: "user", projectId: target.projectId,
            threadId: claim.threadId, rootActionType: target.kind === "skill" ? "skill_run" : "agent_run",
            rootActionLabel: resolved.release.id, scopeType: target.kind === "skill" ? "skill_run" : "agent_run",
            entityType: target.kind, entityId: target.resourceId, displayName: resolved.release.id,
            metadataJson: { runtimeContextId: claim.id, releaseId: target.releaseId, version: resolved.release.version, runId: claim.runId } });
          const fileExportHandler = createFileExportHandler({ storage: auth.supabase.storage, principalId: auth.user.id,
            projectId: target.projectId, activity: { supabase: auth.supabase, actorId: auth.user.id, actorType: "user",
              threadId: claim.threadId, requestId: getRequestId(req) } });
          const { pending, final } = await executeReleasedTarget({ resolved, body, claim, connectionHeaders,
            resourceId: target.resourceId, lineage, fileExportHandler,
            agentReporter: createAgentSseReporter({ controller, encoder, visibility: "verbose", messageEventType: "chunk" }),
            skillReporter: createManifestSseReporter({ controller, encoder, visibility: "verbose" }),
          });
          const interruptId = pending ? randomUUID() : undefined;
          await finishReleaseRun(claim, pending && interruptId ? { id: interruptId, interrupt: pending } : undefined);
          finalized = true;
          status = pending ? "interrupted" : "completed";
          if (pending) emit(target.kind === "agent"
            ? { type: "skill_interrupt", interruptId, interrupt: pending }
            : { type: "interrupt", interruptId, node: pending.node, nodeLabel: pending.nodeLabel,
              feedbackRequest: pending.feedbackRequest, state: pending.state });
          else emit(final);
        } catch (error) {
          if (isMissingMcpHeadersError(error)) emit({ type: "error", status: error.status, ...toMcpErrorPayload(error) });
          else emit({ type: "error", status: error instanceof ReleaseError || error instanceof CapabilityServiceError ? error.status : 500,
            code: error instanceof ReleaseError || error instanceof CapabilityServiceError ? error.code : "INTERNAL_ERROR",
            error: error instanceof ReleaseError || error instanceof CapabilityServiceError ? error.message : "The released execution failed. Start a new conversation before retrying." });
        } finally {
          if (!finalized) await finishReleaseRun(claim).catch(() => undefined);
          if (lineage) await finalizeExecutionLineage(lineage, status).catch(() => undefined);
          controller.close();
        }
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" } });
  } catch (error) {
    if (isMissingMcpHeadersError(error)) return NextResponse.json(toMcpErrorPayload(error), { status: error.status });
    return toReleaseErrorResponse(error);
  }
}

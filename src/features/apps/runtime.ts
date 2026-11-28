import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server.js";
import { toReleaseErrorResponse, ReleaseError } from "@/src/features/authoring/releases";
import { CapabilityServiceError } from "@/src/features/capabilities";
import { executeReleasedTarget } from "@/src/features/execution/releases/execute";
import { finishReleaseRun } from "@/src/features/execution/releases/context";
import { assertReleasedSkillInput, parseReleaseRunRequest } from "@/src/features/execution/releases/request";
import { parseConnectionHeaders } from "@/src/features/execution/releases/resolve";
import { createFileExportHandler } from "@/src/features/execution/skills";
import { createAgentSseReporter, deliverThenSettle, runAfterResponse } from "@/src/features/execution/streaming";
import { enforceRequestPolicy } from "@/src/infrastructure/security/request-policy";
import { isMissingMcpHeadersError, toMcpErrorPayload } from "@/src/infrastructure/mcp/runtime-headers";
import { startExecutionLineage, finalizeExecutionLineage } from "@/src/infrastructure/persistence/execution-lineage";
import { resolveAppTarget } from "./resolve";
import { assertAppReleaseAvailable } from "./lifecycle";
import { claimAppRun } from "./runtime-context";
import { authorizeAppRun } from "./runtime-auth";

function publicRuntimeError(error: unknown) {
  if (isMissingMcpHeadersError(error)) return { status: error.status, ...toMcpErrorPayload(error) };
  return { status: error instanceof ReleaseError || error instanceof CapabilityServiceError ? error.status : 500,
    error: { code: error instanceof ReleaseError || error instanceof CapabilityServiceError ? error.code : "INTERNAL_ERROR",
      message: error instanceof ReleaseError || error instanceof CapabilityServiceError ? error.message : "The App execution failed. Start a new thread before retrying." } };
}

/** Runs an App entry point: preview without `releaseRef`, otherwise the release it names by version (`v2`) or ID. */
export async function runApp(req: Request, appId: string, entryPointId: string, releaseRef?: string) {
  try {
    const access = await authorizeAppRun(req, appId, releaseRef, entryPointId);
    if ("response" in access) return access.response;
    const { releaseId } = access;
    const denied = enforceRequestPolicy(req, { key: "apps:run", userId: access.principal, maxRequests: 20, windowMs: 60000, requireTrustedOrigin: access.requireTrustedOrigin });
    if (denied) return denied;
    // Lifecycle and target resolution are independent reads; a retired release still wins as the error.
    const [availability, resolution] = await Promise.allSettled([
      releaseId ? assertAppReleaseAvailable(access.supabase, access.app.project_id, appId, releaseId) : undefined,
      resolveAppTarget(access.supabase, access.app, entryPointId, releaseId),
    ]);
    if (availability.status === "rejected") throw availability.reason;
    if (resolution.status === "rejected") throw resolution.reason;
    const target = resolution.value;
    const body = parseReleaseRunRequest(await req.json(), target.point.kind);
    if (target.point.kind === "skill") assertReleasedSkillInput(target.resolved.skillReleases[0].execution_manifest_json, body);
    const connectionHeaders = parseConnectionHeaders(body.mcpHeaders, target.resolved.servers);
    if (target.resolved.agent && !target.resolved.agent.snapshot_json.model_profiles[body.profile]) throw new ReleaseError("RELEASE_NOT_READY", 422, "This release does not contain the selected model profile.");
    const claim = await claimAppRun(access, target, body);
    const selectedTarget = { mode: releaseId ? "release" : "preview", appId,
      ...(target.release ? { appReleaseId: target.release.id, version: target.release.version } : { compositionRevision: target.app.composition_revision }),
      entryPointId, resourceReleaseId: target.point.release_id, modelProfile: body.profile };
    const run = async (reporter: Parameters<typeof executeReleasedTarget>[0]["agentReporter"]) => {
      let finalized = false;
      let status: "completed" | "interrupted" | "failed" = "failed";
      let lineage: Awaited<ReturnType<typeof startExecutionLineage>> | undefined;
      try {
        lineage = await startExecutionLineage({ actorId: access.keyId ? access.principal : access.actorId, actorType: access.actorType,
          projectId: target.app.project_id, threadId: claim.threadId,
          rootActionType: target.point.kind === "skill" ? "skill_run" : "agent_run", rootActionLabel: target.app.name,
          scopeType: target.point.kind === "skill" ? "skill_run" : "agent_run", entityType: target.point.kind,
          entityId: target.resourceId, displayName: target.app.name,
          metadataJson: { runtimeContextId: claim.id, runId: claim.runId, target: selectedTarget } });
        const fileExportHandler = createFileExportHandler({ storage: access.supabase.storage,
          principalId: access.keyId ? access.principal : access.actorId, projectId: target.app.project_id });
        const result = await executeReleasedTarget({ resolved: target.resolved, body, claim, connectionHeaders,
          resourceId: target.resourceId, agentReporter: reporter, skillReporter: {}, fileExportHandler, lineage });
        const interruptId = result.pending ? randomUUID() : undefined;
        // A pending interrupt must be recorded before the client can see it and resume.
        await finishReleaseRun(claim, result.pending && interruptId ? { id: interruptId, interrupt: result.pending } : undefined);
        finalized = true;
        status = result.pending ? "interrupted" : "completed";
        const outcome = { status, runId: claim.runId, target: selectedTarget,
          ...(result.pending ? { interruptId, interrupt: { node: result.pending.node, nodeLabel: result.pending.nodeLabel, feedbackRequest: result.pending.feedbackRequest } }
            : target.point.kind === "skill" ? { result: result.final.result }
              : { message: result.final.message, structuredResponse: result.final.structuredResponse }) };
        // Lineage finalization is bookkeeping: the caller runs it after delivering the outcome.
        const completedLineage = lineage, completedStatus = status;
        lineage = undefined;
        return { outcome, settle: () => finalizeExecutionLineage(completedLineage, completedStatus).catch(() => undefined) };
      } finally {
        if (!finalized) await finishReleaseRun(claim).catch(() => undefined);
        if (lineage) await finalizeExecutionLineage(lineage, status).catch(() => undefined);
      }
    };
    if (target.point.kind === "skill") {
      const { outcome, settle } = await run({});
      await runAfterResponse(settle);
      return NextResponse.json(outcome, { headers: { "Cache-Control": "no-store" } });
    }
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (data: Record<string, unknown>) => controller.enqueue(encoder.encode(`data: ${JSON.stringify({ ...data, runId: claim.runId, target: selectedTarget })}\n\n`));
        try {
          const { outcome, settle } = await run(createAgentSseReporter({ controller, encoder, visibility: "standard", metadata: { runId: claim.runId } }));
          await deliverThenSettle(() => {
            if ("interruptId" in outcome) emit({ type: "skill_interrupt", interruptId: outcome.interruptId, interrupt: outcome.interrupt });
            emit({ type: "done", ...outcome });
          }, [settle]);
        } catch (error) { emit({ type: "error", ...publicRuntimeError(error) }); }
        finally { controller.close(); }
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" } });
  } catch (error) {
    if (isMissingMcpHeadersError(error)) return NextResponse.json(toMcpErrorPayload(error), { status: error.status });
    return toReleaseErrorResponse(error);
  }
}

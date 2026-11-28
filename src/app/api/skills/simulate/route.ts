import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import {
  compileAndRunAgent,
  loadLiveSkillDependencies,
  createFileExportHandler,
} from "@/src/features/execution/skills";
import { createManifestSseReporter, deliverThenSettle } from "@/src/features/execution/streaming";
import {
  finalizeExecutionLineage,
  startExecutionLineage,
} from "@/src/infrastructure/persistence/execution-lineage";
import { buildScopedThreadId } from "@/src/infrastructure/persistence/thread-id";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";
import { enforceRequestPolicy } from "@/src/infrastructure/security/request-policy";
import { getRequestId, safeLogActivity } from "@/src/infrastructure/activity-log";
import {
  extractMcpRuntimeHeaders,
  isMissingMcpHeadersError,
  toMcpErrorPayload,
} from "@/src/infrastructure/mcp/runtime-headers";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;
    const requestId = getRequestId(req);
    const policyResponse = enforceRequestPolicy(req, {
      key: "skills:simulate",
      userId: auth.user.id,
      maxRequests: 20,
      windowMs: 60_000,
    });
    if (policyResponse) {
      await safeLogActivity(auth.supabase, {
        actorId: auth.user.id,
        actorType: "user",
        action: policyResponse.status === 429 ? "request.throttled" : "access.denied",
        status: "denied",
        requestId,
        error: { status: policyResponse.status },
      });
      return policyResponse;
    }

    const { config, input, thread_id, resume_value } = await req.json();

    if (!config) {
      return NextResponse.json(
        { error: "Missing Skill Configuration" },
        { status: 400 }
      );
    }

    // Skill input is structured; JSON-encoded strings are not decoded.
    const isInputObject =
      typeof input === "object" && input !== null && !Array.isArray(input);
    if (resume_value === undefined && !isInputObject) {
      return NextResponse.json(
        { error: "Supply Skill input as a JSON object whose fields match the Skill's trigger." },
        { status: 400 }
      );
    }

    const projectId =
      typeof config.project_id === "string" ? config.project_id.trim() : "";

    if (!projectId) {
      return NextResponse.json(
        { error: "Skill simulations require config.project_id." },
        { status: 400 }
      );
    }

    if (process.env.LANGCHAIN_API_KEY) {
      process.env.LANGCHAIN_TRACING_V2 = "true";
      process.env.LANGCHAIN_PROJECT = config.skill_id || "Trellis_Skills";
    }

    const { supabase } = auth;
    const scopedThreadId = buildScopedThreadId({
      principalId: auth.user.id,
      projectId,
      threadId:
        typeof thread_id === "string" && thread_id.trim().length > 0
          ? thread_id.trim()
          : randomUUID(),
    });
    // Dependencies and the run record are independent, so load them together.
    const [dependencies, lineageResult] = await Promise.allSettled([
      loadLiveSkillDependencies(supabase, projectId),
      startExecutionLineage({
      actorId: auth.user.id,
      actorType: "user",
      projectId,
      threadId: scopedThreadId,
      rootActionType: "skill_run",
      rootActionLabel: config.name || config.skill_id || "Skill simulation",
      scopeType: "skill_run",
      entityType: "skill",
      entityId: config.skill_id || config.id || "skill",
      displayName: config.name || config.skill_id || "Skill",
      metadataJson: { simulation: true },
      }),
    ]);
    if (dependencies.status === "rejected") {
      if (lineageResult.status === "fulfilled") {
        await finalizeExecutionLineage(lineageResult.value, "failed").catch(() => undefined);
      }
      throw dependencies.reason;
    }
    if (lineageResult.status === "rejected") throw lineageResult.reason;
    const { projectServers } = dependencies.value;
    const executionLineage = lineageResult.value;
    const fileExportHandler = createFileExportHandler({
      storage: supabase.storage,
      principalId: auth.user.id,
      projectId,
      activity: {
        supabase,
        actorId: auth.user.id,
        actorType: "user",
        threadId: scopedThreadId,
        requestId,
      },
    });
    const runtimeMcpHeaders = extractMcpRuntimeHeaders(
      req.headers,
      projectServers
    );
    // Start logs never fail and do not affect the run, so they are written while
    // it executes and awaited with the rest of the bookkeeping.
    const startLogs = Promise.all([
      safeLogActivity(supabase, {
      actorId: auth.user.id,
      actorType: "user",
      projectId,
      entityType: "skill",
      entityId: typeof config.id === "string" ? config.id : null,
      action: "skill.simulated",
      status: "started",
      threadId: scopedThreadId,
      requestId,
      summary: { resume: resume_value !== undefined },
      }),
      resume_value === undefined ? undefined : safeLogActivity(supabase, {
        actorId: auth.user.id,
        actorType: "user",
        projectId,
        entityType: "skill",
        entityId: typeof config.id === "string" ? config.id : null,
        action: "skill.resumed",
        status: "resumed",
        threadId: scopedThreadId,
        requestId,
      }),
    ]);
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const reporter = createManifestSseReporter({
          controller,
          encoder,
          visibility: "verbose",
        });
        let executionStatus: "completed" | "interrupted" | "failed" = "completed";
        let event: Record<string, unknown>;
        const bookkeeping: Array<() => Promise<unknown>> = [() => startLogs];
        const logRun = (status: "completed" | "interrupted" | "failed", error?: { message: string }) =>
          bookkeeping.push(() => safeLogActivity(supabase, {
            actorId: auth.user.id,
            actorType: "user",
            projectId,
            entityType: "skill",
            entityId: typeof config.id === "string" ? config.id : null,
            action: "skill.simulated",
            status,
            threadId: scopedThreadId,
            requestId,
            ...(error ? { error } : {}),
          }));

        try {
          const result = await compileAndRunAgent(
            config,
            projectServers,
            isInputObject ? input : {},
            reporter,
            scopedThreadId,
            resume_value,
            runtimeMcpHeaders,
            fileExportHandler,
            executionLineage
          );

          executionStatus = result.__interrupted__ ? "interrupted" : "completed";
          logRun(executionStatus);
          event = result.__interrupted__
            ? {
                type: "interrupt",
                node: result.__active_node__,
                nodeLabel: result.__active_node_label__,
                feedbackRequest: result.__feedback_request__,
                state: result,
              }
            : { type: "final", result };
        } catch (error) {
          executionStatus = "failed";
          const message =
            error instanceof Error ? error.message : "Unknown error";
          logRun("failed", { message });
          if (isMissingMcpHeadersError(error)) {
            bookkeeping.push(() => safeLogActivity(supabase, {
              actorId: auth.user.id,
              actorType: "user",
              projectId,
              entityType: "mcp_server",
              entityId: error.serverId,
              action: "mcp.header_validation_failed",
              status: "failed",
              threadId: scopedThreadId,
              requestId,
              error: {
                code: error.code,
                missing_headers: error.missingHeaders,
                server_id: error.serverId,
              },
            }));
          }
          event = isMissingMcpHeadersError(error)
            ? { type: "error", status: error.status, ...toMcpErrorPayload(error) }
            : { type: "error", error: message };
        }

        // The client gets the outcome first; logs and lineage finish before the stream closes.
        bookkeeping.push(() => finalizeExecutionLineage(executionLineage, executionStatus));
        await deliverThenSettle(
          () => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`)),
          bookkeeping
        );
        controller.close();
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("Execution Error:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

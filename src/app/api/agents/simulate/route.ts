import { randomUUID } from "crypto";
import { createDefaultModelConfig, ModelConfigError, normalizeSkillReleaseBindings, SkillReleaseBindingError } from "@/src/features/authoring";
import { NextResponse } from "next/server";
import {
  DEFAULT_AGENT_MODEL_STRATEGY,
  isAgentModelStrategy,
  resumeInterruptedSkill,
  runExecutiveAgent,
  type SkillInterruptPayload,
} from "@/src/features/execution/agents";
import { GraphValidationError, createFileExportHandler, loadLiveAgentSkills } from "@/src/features/execution/skills";
import { createAgentSseReporter } from "@/src/features/execution/streaming";
import type { AgentConfig } from "@/src/features/authoring";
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
      key: "agents:simulate",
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

    const body = await req.json();
    const { config, agentConfig, input, thread_id, resume_skill_interrupt } = body;
    const modelStrategy =
      body.model_strategy === undefined
        ? DEFAULT_AGENT_MODEL_STRATEGY
        : body.model_strategy;

    if (!isAgentModelStrategy(modelStrategy)) {
      return NextResponse.json(
        { error: 'Invalid model_strategy. Expected "reasoning" or "fast".' },
        { status: 400 }
      );
    }
    const submittedConfig = config ?? agentConfig;

    if (!submittedConfig || typeof submittedConfig !== "object" || Array.isArray(submittedConfig)) {
      return NextResponse.json(
        { error: "Missing Agent Config" },
        { status: 400 }
      );
    }

    const projectId =
      typeof submittedConfig.project_id === "string"
        ? submittedConfig.project_id.trim()
        : "";

    if (!projectId) {
      return NextResponse.json(
        { error: "Agent simulations require config.project_id." },
        { status: 400 }
      );
    }

    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!Array.isArray(submittedConfig.skills) || submittedConfig.skills.some(
      (value: unknown) => typeof value !== "string" || !uuidPattern.test(value)
    )) {
      return NextResponse.json(
        { error: "Skills must be an array of Skill IDs." },
        { status: 400 }
      );
    }
    if (submittedConfig.system_prompt !== undefined && typeof submittedConfig.system_prompt !== "string") {
      return NextResponse.json(
        { error: "Behavior prompt must be text." },
        { status: 400 }
      );
    }

    // Execute only the submitted editor values; never load or update the live Agent.
    const targetConfig: AgentConfig = {
      id: typeof submittedConfig.id === "string" ? submittedConfig.id : "",
      project_id: projectId,
      name: typeof submittedConfig.name === "string" ? submittedConfig.name : "",
      description: typeof submittedConfig.description === "string" ? submittedConfig.description : "",
      system_prompt: submittedConfig.system_prompt ?? "",
      model: submittedConfig.model == null ? null : createDefaultModelConfig(submittedConfig.model),
      skill_releases: normalizeSkillReleaseBindings(submittedConfig.skill_releases ?? [], submittedConfig.skills),
      skills: [...new Set<string>(submittedConfig.skills.map((value: string) => value.toLowerCase()))],
    };
    const { supabase } = auth;
    const { skills: allSkills, projectServers } = await loadLiveAgentSkills(
      supabase, projectId, targetConfig.skills || []
    );
    const scopedThreadId = buildScopedThreadId({
      principalId: auth.user.id,
      projectId,
      threadId:
        typeof thread_id === "string" && thread_id.trim().length > 0
          ? thread_id.trim()
          : randomUUID(),
    });
    if (resume_skill_interrupt?.interrupt) {
      const interrupt = resume_skill_interrupt.interrupt as SkillInterruptPayload;
      const prefix = `${scopedThreadId}_skill_${interrupt.skillId}_`;
      if (typeof interrupt.skillThreadId !== "string" || !interrupt.skillThreadId.startsWith(prefix) ||
          !allSkills.some(skill => skill.id === interrupt.skillId)) {
        return NextResponse.json({ error: "Interrupt does not belong to this Agent thread." }, { status: 400 });
      }
    }
    const executionLineage = await startExecutionLineage({
      actorId: auth.user.id,
      actorType: "user",
      projectId,
      threadId: scopedThreadId,
      rootActionType: "agent_run",
      rootActionLabel: targetConfig.name || targetConfig.id || "Agent simulation",
      scopeType: "agent_run",
      entityType: "agent",
      entityId: targetConfig.id || "agent",
      displayName: targetConfig.name || targetConfig.id || "Agent",
      metadataJson: { simulation: true },
    });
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
    await safeLogActivity(supabase, {
      actorId: auth.user.id,
      actorType: "user",
      projectId,
      entityType: "agent",
      entityId: typeof targetConfig.id === "string" ? targetConfig.id : null,
      action: "agent.simulated",
      status: "started",
      threadId: scopedThreadId,
      requestId,
      summary: { resume: Boolean(resume_skill_interrupt?.interrupt) },
    });

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const reporter = createAgentSseReporter({
          controller,
          encoder,
          visibility: "verbose",
          messageEventType: "chunk",
          includeMessageChunks: false,
        });
        let executionStatus: "completed" | "interrupted" | "failed" = "completed";

        try {
          let agentInput = typeof input === "string" ? input : "";
          let resumedStructuredResponse: unknown = undefined;

          if (resume_skill_interrupt?.interrupt) {
            await safeLogActivity(supabase, {
              actorId: auth.user.id,
              actorType: "user",
              projectId,
              entityType: "skill",
              action: "skill.resumed",
              status: "resumed",
              threadId: scopedThreadId,
              requestId,
            });
            const resumeResult = await resumeInterruptedSkill(
              allSkills,
              projectServers,
              resume_skill_interrupt.interrupt as SkillInterruptPayload,
              resume_skill_interrupt.resumeData,
              reporter,
              runtimeMcpHeaders,
              fileExportHandler
            );

            if (resumeResult.status === "interrupted") {
              executionStatus = "interrupted";
              await safeLogActivity(supabase, {
                actorId: auth.user.id,
                actorType: "user",
                projectId,
                entityType: "skill",
                action: "skill.interrupted",
                status: "interrupted",
                threadId: scopedThreadId,
                requestId,
              });
              controller.close();
              return;
            }

            resumedStructuredResponse = resumeResult.result.result;

            agentInput = `A paused skill has now resumed and completed after receiving human input. Continue the original task using this exact skill result. Do not rerun that skill unless another workflow is required.\n\nSkill result:\n${JSON.stringify(resumeResult.result)}`;
          }

          const agentResult = await runExecutiveAgent(
            targetConfig,
            allSkills,
            projectServers,
            agentInput,
            scopedThreadId,
            reporter,
            {
              modelStrategy,
              runtimeMcpHeaders,
              fileExportHandler,
              lineage: executionLineage,
            }
          );

          if (agentResult.interrupted) {
            executionStatus = "interrupted";
            await safeLogActivity(supabase, {
              actorId: auth.user.id,
              actorType: "user",
              projectId,
              entityType: "agent",
              entityId: typeof targetConfig.id === "string" ? targetConfig.id : null,
              action: "agent.simulated",
              status: "interrupted",
              threadId: scopedThreadId,
              requestId,
            });
            controller.close();
            return;
          }
          executionStatus = "completed";

          await safeLogActivity(supabase, {
            actorId: auth.user.id,
            actorType: "user",
            projectId,
            entityType: "agent",
            entityId: typeof targetConfig.id === "string" ? targetConfig.id : null,
            action: "agent.simulated",
            status: "completed",
            threadId: scopedThreadId,
            requestId,
          });

          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                type: "final",
                message: agentResult.message || "",
                structuredResponse:
                  agentResult.structuredResponse ??
                  resumedStructuredResponse ??
                  null,
              })}\n\n`
            )
          );
          controller.close();
        } catch (error) {
          const payload = isMissingMcpHeadersError(error)
            ? {
                type: "error",
                status: error.status,
                ...toMcpErrorPayload(error),
              }
            : null;
          const message =
            error instanceof Error ? error.message : "Unknown error";
          console.error("\n🔥 [FATAL] AGENT EXECUTION CRASHED:", error);
          await safeLogActivity(supabase, {
            actorId: auth.user.id,
            actorType: "user",
            projectId,
            entityType: "agent",
            entityId: typeof targetConfig.id === "string" ? targetConfig.id : null,
            action: "agent.simulated",
            status: "failed",
            threadId: scopedThreadId,
            requestId,
            error: { message },
          });
          if (isMissingMcpHeadersError(error)) {
            await safeLogActivity(supabase, {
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
            });
          }
          const eventPayload = payload || { type: "error", error: message };

          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(eventPayload)}\n\n`)
          );
          controller.close();
          executionStatus = "failed";
        } finally {
          await finalizeExecutionLineage(executionLineage, executionStatus).catch(
            () => undefined
          );
        }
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
    console.error("Agent Simulation Error:", error);
    return NextResponse.json({ error: message }, { status: error instanceof SkillReleaseBindingError || error instanceof ModelConfigError || error instanceof GraphValidationError ? 400 : 500 });
  }
}

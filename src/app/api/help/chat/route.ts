import { DEFAULT_MODELS } from "@/src/features/authoring";
// src/app/api/help/chat/route.ts
import { NextResponse } from "next/server";
import { ChatOpenAI } from "@langchain/openai";
import {
  HumanMessage,
  SystemMessage,
  AIMessage,
} from "@langchain/core/messages";
import { requireAuthenticatedSupabase } from "@/src/infrastructure/supabase/route-auth";
import { enforceRequestPolicy } from "@/src/infrastructure/security/request-policy";
import { HELP_AI_CONTEXT } from "@/src/features/help/docs";
import { getExecutionModelOptions } from "@/src/features/execution";
import { randomUUID } from "node:crypto";
import {
  createExecutionLineageCallbacksWithModel,
  finalizeExecutionLineage,
  startExecutionLineage,
} from "@/src/infrastructure/persistence/execution-lineage";

export const runtime = "nodejs";
export const maxDuration = 60;

type ChatRequestMessage = {
  role: "user" | "assistant";
  content: string;
};

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export async function POST(req: Request) {
  try {
    const auth = await requireAuthenticatedSupabase();
    if ("response" in auth) return auth.response;
    const policyResponse = enforceRequestPolicy(req, {
      key: "help:chat",
      userId: auth.user.id,
      maxRequests: 12,
      windowMs: 60_000,
    });
    if (policyResponse) return policyResponse;

    const body = (await req.json()) as { messages?: ChatRequestMessage[]; projectId?: string };
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const requestedProjectId = body.projectId?.trim() || "";
    const { data: project } = requestedProjectId
      ? await auth.supabase.from("projects").select("id").eq("id", requestedProjectId).maybeSingle()
      : { data: null };
    const projectId = project?.id || null;
    const lineage = projectId
      ? await startExecutionLineage({
          actorId: auth.user.id,
          actorType: "user",
          projectId,
          threadId: `help:${auth.user.id}:${projectId}:${randomUUID()}`,
          rootActionType: "help_chat",
          rootActionLabel: "Help chat",
          scopeType: "help_chat",
          entityType: "help_chat",
          entityId: "help_chat",
          displayName: "Help chat",
          metadataJson: { source: "help_chat" },
        })
      : null;

    const llm = new ChatOpenAI({
      modelName: DEFAULT_MODELS.help,
      ...getExecutionModelOptions(DEFAULT_MODELS.help, 0.0),
    });

    const systemPrompt =
      new SystemMessage(`You are a helpful, expert AI assistant for the Trellis application. 
Your job is to help users understand the platform and apply its concepts to their specific goals. 
Use the documentation context below as your source of truth for how the platform works. 

If a user asks how to build a specific use case (like an applied programming exercise, a research agent, etc.), DO NOT refuse to answer. Instead, infer how they could build it using Trellis primitives (Projects, Agents, Skills, Triggers, Tools, MCP Actions, Interrupts, Responses, typed pin dataflow, and run state). Provide step-by-step guidance applying the taxonomy to their goal, suggesting what tools or MCP actions they might need and how to wire them up in the canvas.

Keep answers friendly, constructive, practical, and formatted in markdown.

--- DOCUMENTATION CONTEXT ---
${HELP_AI_CONTEXT}
`);

    const formattedMessages = messages.map((message) =>
      message.role === "user"
        ? new HumanMessage(message.content)
        : new AIMessage(message.content)
    );

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          const llmStream = await llm.stream(
            [systemPrompt, ...formattedMessages],
            lineage
              ? { callbacks: createExecutionLineageCallbacksWithModel(lineage, DEFAULT_MODELS.help) }
              : undefined
          );
          for await (const chunk of llmStream) {
            const content =
              typeof chunk.content === "string"
                ? chunk.content
                : chunk.content
                  ? JSON.stringify(chunk.content)
                  : "";

            if (content) {
              controller.enqueue(
                encoder.encode(`data: ${JSON.stringify({ text: content })}\n\n`)
              );
            }
          }
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          if (lineage) await finalizeExecutionLineage(lineage, "completed");
          controller.close();
        } catch (error: unknown) {
          if (lineage) await finalizeExecutionLineage(lineage, "failed").catch(() => undefined);
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ error: getErrorMessage(error) })}\n\n`
            )
          );
          controller.close();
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
  } catch (error: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(error) },
      { status: 500 }
    );
  }
}

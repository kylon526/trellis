import type {
  AgentExecutionReporter,
  AgentMessageChunk,
} from "@/src/features/execution/agents";
import type { ManifestExecutionReporter } from "@/src/features/execution/skills/runtime/types";

export type StreamVisibility = "debug" | "verbose" | "standard";

type StreamContext = {
  controller: ReadableStreamDefaultController<Uint8Array>;
  encoder: TextEncoder;
  visibility: StreamVisibility;
};

type AgentStreamContext = StreamContext & {
  metadata?: Record<string, string>;
  messageEventType?: "chunk" | "message";
  includeMessageChunks?: boolean;
};

function enqueueEvent(
  controller: ReadableStreamDefaultController<Uint8Array>,
  encoder: TextEncoder,
  payload: Record<string, unknown>
) {
  controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
}

export function createManifestSseReporter({
  controller,
  encoder,
  visibility,
}: StreamContext): ManifestExecutionReporter {
  const includeInternals = visibility === "verbose";

  if (visibility === "standard") {
    return {};
  }

  return {
    onNodeStart: (node, modelName) =>
      enqueueEvent(controller, encoder, {
        type: "node_start",
        node,
        ...(includeInternals ? { modelName } : {}),
      }),
    onNodeEnd: (node, stateUpdates, reasoning, fullState, modelName) =>
      enqueueEvent(controller, encoder, {
        type: "node_end",
        node,
        ...(includeInternals
          ? { stateUpdates, reasoning, fullState, modelName }
          : { summary: "completed" }),
      }),
    onEdgeTraversal: (source, target, condition, reasoning) =>
      enqueueEvent(controller, encoder, {
        type: "edge_traversal",
        source,
        target,
        ...(includeInternals ? { condition, reasoning } : {}),
      }),
    ...(includeInternals
      ? {
          onToolStart: (toolName, args) =>
            enqueueEvent(controller, encoder, {
              type: "tool_start",
              toolName,
              args,
            }),
          onToolEnd: (toolName, result) =>
            enqueueEvent(controller, encoder, {
              type: "tool_end",
              toolName,
              result,
            }),
        }
      : {}),
  };
}

export function createAgentSseReporter({
  controller,
  encoder,
  visibility,
  metadata,
  messageEventType = "message",
  includeMessageChunks = true,
}: AgentStreamContext): AgentExecutionReporter {
  const includeInternals = visibility === "verbose";

  const event = (payload: Record<string, unknown>) =>
    enqueueEvent(controller, encoder, { ...payload, ...metadata });

  const messageReporter = includeMessageChunks
    ? {
        onMessageChunk: (chunk: AgentMessageChunk) =>
          event({ type: messageEventType, chunk }),
      }
    : {};
  const routingReporter = {
    onRoutingDecision: (decision: Parameters<
      NonNullable<AgentExecutionReporter["onRoutingDecision"]>
    >[0]) => event({ type: "routing_decision", decision }),
  };
  const draftReporter = {
    onInternalDraft: (draft: string) =>
      event({ type: "internal_draft", draft }),
  };

  if (visibility === "standard") {
    return {
      ...messageReporter,
      onSkillInterrupt: (interrupt) =>
        event({
          type: "skill_interrupt",
          interrupt,
        }),
    };
  }

  if (visibility === "debug") {
    return {
      ...messageReporter,
      onSkillStart: (skillName, args) =>
        event({
          type: "skill_start",
          skillName,
          args,
        }),
      onSkillEnd: (skillName, result) =>
        event({
          type: "skill_end",
          skillName,
          result,
        }),
      onSkillInterrupt: (interrupt) =>
        event({
          type: "skill_interrupt",
          interrupt,
        }),
    };
  }

  return {
    ...messageReporter,
    ...routingReporter,
    ...draftReporter,
    onSkillStart: (skillName, args) =>
      event({
        type: "skill_start",
        skillName,
        ...(includeInternals ? { args } : {}),
      }),
    onSkillEnd: (skillName, result) =>
      event({
        type: "skill_end",
        skillName,
        ...(includeInternals ? { result } : {}),
      }),
    onSkillNodeStart: (skillName, nodeId, modelName) =>
      event({
        type: "skill_node_start",
        skillName,
        nodeId,
        ...(includeInternals ? { modelName } : {}),
      }),
    onSkillNodeEnd: (
      skillName,
      nodeId,
      updates,
      reasoning,
      fullState,
      modelName
    ) =>
      event({
        type: "skill_node_end",
        skillName,
        nodeId,
        ...(includeInternals
          ? { updates, reasoning, fullState, modelName }
          : { summary: "completed" }),
      }),
    onSkillEdgeTraversal: (skillName, source, target, condition, reasoning) =>
      event({
        type: "skill_edge_traversal",
        skillName,
        source,
        target,
        ...(includeInternals ? { condition, reasoning } : {}),
      }),
    ...(includeInternals
      ? {
          onSkillToolStart: (skillName, toolName, args) =>
            event({
              type: "skill_tool_start",
              skillName,
              toolName,
              args,
            }),
          onSkillToolEnd: (skillName, toolName, result) =>
            event({
              type: "skill_tool_end",
              skillName,
              toolName,
              result,
            }),
        }
      : {}),
    onSkillInterrupt: (interrupt) =>
      event({
        type: "skill_interrupt",
        interrupt,
      }),
  };
}

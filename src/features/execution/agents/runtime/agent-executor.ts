import { AGENT_FINAL_USER_TEMPLATE, renderAgentPrompt } from "./prompts";
import { ChatOpenAI } from "@langchain/openai";
import type { AgentReleaseSnapshot, SkillReleaseManifest } from "@/src/features/authoring";
import { createFrozenModel, resolveFrozenAdapter } from "@/src/features/execution/shared/frozen-model";
import { resolveAgentModel } from "@/src/features/authoring";
import { createAgent } from "langchain";
import {
  HumanMessage,
  SystemMessage,
  mapChatMessagesToStoredMessages,
  mapStoredMessagesToChatMessages,
  type BaseMessage,
} from "@langchain/core/messages";
import { DynamicStructuredTool } from "@langchain/core/tools";
import { z } from "zod";
import type {
  AgentConfig,
  SkillConfig,
  TriggerManifestNode,
} from "@/src/features/authoring";
import type { MCPServerConfig } from "@/src/features/capabilities";
import type { McpRuntimeHeaders } from "@/src/infrastructure/mcp/runtime-headers";
import type { ExecutionLineage } from "@/src/infrastructure/persistence/execution-lineage";
import { createExecutionLineageCallbacksWithModel } from "@/src/infrastructure/persistence/execution-lineage";
import {
  ensureDbSetup,
  getCheckpointer,
} from "@/src/infrastructure/persistence/checkpointer";
import {
  completeExecutionScope,
  findExecutionScopeByThreadAndEntity,
  getExecutionSessionById,
  spawnExecutionScope,
} from "@/src/infrastructure/persistence/execution-lineage";
import { logRuntimeDebug } from "@/src/infrastructure/logging/runtime";
import { executeAgentManifest } from "@/src/features/execution/skills";
import { mapSchemaToZod } from "@/src/features/execution/shared/schema-mapper";
import {
  getExecutionModelOptions,
} from "@/src/features/execution/shared/openai-execution-model";
import type {
  FileExportHandler,
  ManifestNode,
} from "@/src/features/execution/skills";

/**
 * Generates a safe, alphanumeric tool name for LangChain compatibility.
 * Appends a short hash to prevent naming collisions between similarly named tools.
 */
export const generateSafeToolName = (name: string, id: string) => {
  const safeName = name.replace(/[^a-zA-Z0-9_-]/g, "_");
  const shortHash = id.replace(/[^a-zA-Z0-9]/g, "").substring(0, 6);
  return `${safeName}_${shortHash}`;
};

export interface AgentExecutionReporter {
  onMessageChunk?: (chunk: AgentMessageChunk) => void;
  onRoutingDecision?: (decision: AgentRoutingDecision) => void;
  onInternalDraft?: (draft: string) => void;
  onSkillStart?: (skillName: string, args: Record<string, unknown>) => void;
  onSkillEnd?: (skillName: string, result: unknown) => void;
  onSkillNodeStart?: (
    skillName: string,
    nodeName: string,
    modelName?: string
  ) => void;
  onSkillNodeEnd?: (
    skillName: string,
    nodeName: string,
    stateUpdates: Record<string, unknown>,
    reasoning?: string,
    fullState?: Record<string, unknown>,
    modelName?: string
  ) => void;
  onSkillEdgeTraversal?: (
    skillName: string,
    sourceName: string,
    targetName: string,
    condition?: string,
    reasoning?: string
  ) => void;
  onSkillToolStart?: (
    skillName: string,
    toolName: string,
    args: Record<string, unknown>
  ) => void;
  onSkillToolEnd?: (
    skillName: string,
    toolName: string,
    result: unknown
  ) => void;
  onSkillInterrupt?: (interrupt: SkillInterruptPayload) => void;
}

export type AgentMessageChunk =
  | string
  | {
      text: string;
      messageId?: string;
      replace?: boolean;
    };

export interface ExecutiveAgentResult {
  success: boolean;
  interrupted?: boolean;
  interrupt?: SkillInterruptPayload;
  message?: string;
  structuredResponse?: unknown;
}

export type AgentModelStrategy = "fast" | "reasoning";

export const DEFAULT_AGENT_MODEL_STRATEGY: AgentModelStrategy =
  "reasoning";

export function isAgentModelStrategy(
  value: unknown
): value is AgentModelStrategy {
  return value === "fast" || value === "reasoning";
}

export interface AgentRoutingDecision {
  phase:
    | "runtime_path"
    | "initial_model"
    | "delegate_inventory"
    | "final_model";
  summary: string;
  modelName?: string;
  delegates?: Array<{ name: string; capability: string }>;
}

interface RunExecutiveAgentOptions {
  responseMode?: "single_pass" | "delegation_then_final_response";
  modelStrategy?: AgentModelStrategy;
  runtimeMcpHeaders?: McpRuntimeHeaders;
  fileExportHandler?: FileExportHandler;
  lineage?: ExecutionLineage;
  frozen?: {
    snapshot: AgentReleaseSnapshot;
    profile: "default" | "fast" | "reasoning";
    manifests: Record<string, SkillReleaseManifest>;
    connectionHeaders: Record<string, McpRuntimeHeaders>;
  };
}

export type SkillInterruptPayload = {
  skillId: string;
  skillName: string;
  skillThreadId: string;
  node: string;
  nodeLabel?: string;
  feedbackRequest?: string;
  state?: Record<string, unknown>;
};

class SkillInterruptSignal extends Error {
  constructor(readonly interrupt: SkillInterruptPayload) {
    super(`Skill interrupted at node ${interrupt.node}`);
    this.name = "SkillInterruptSignal";
  }
}

function isSkillInterruptSignal(error: unknown): error is SkillInterruptSignal {
  return error instanceof SkillInterruptSignal;
}

function getMessageText(content: unknown): string {
  if (typeof content === "string") return content;

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          return String(part.text || "");
        }
        return "";
      })
      .filter(Boolean)
      .join("");
  }

  return "";
}

function getMessageRole(message: unknown): string {
  if (!message || typeof message !== "object") return "";

  if ("role" in message && typeof message.role === "string") {
    return message.role;
  }

  if ("type" in message && typeof message.type === "string") {
    return message.type;
  }

  return "";
}

function getMessageId(message: unknown): string | undefined {
  if (!message || typeof message !== "object") return undefined;

  if ("id" in message && typeof message.id === "string" && message.id.trim()) {
    return message.id;
  }

  return undefined;
}

function extractFinalAssistantMessage(result: unknown): string {
  if (!result || typeof result !== "object") return "";

  const maybeMessages = (result as { messages?: unknown }).messages;
  if (!Array.isArray(maybeMessages) || maybeMessages.length === 0) return "";

  for (let index = maybeMessages.length - 1; index >= 0; index -= 1) {
    const message = maybeMessages[index];
    if (!message || typeof message !== "object") continue;

    const role = getMessageRole(message);

    if (role === "assistant" || role === "ai") {
      return getMessageText(
        "content" in message ? (message as { content?: unknown }).content : ""
      );
    }
  }

  return "";
}

function extractStructuredResponse(result: unknown): unknown {
  if (!result || typeof result !== "object") return undefined;
  return "structuredResponse" in result
    ? (result as { structuredResponse?: unknown }).structuredResponse
    : undefined;
}

function cloneMessages(messages: BaseMessage[]): BaseMessage[] {
  const storedMessages = mapChatMessagesToStoredMessages(messages);
  return mapStoredMessagesToChatMessages(structuredClone(storedMessages));
}

export function buildAgentInputMessages(userInput: string): BaseMessage[] {
  return [new HumanMessage(userInput)];
}

function stringifyPromptValue(value: unknown, maxChars = 20_000) {
  if (value === undefined) return "none";

  const text =
    typeof value === "string" ? value : JSON.stringify(value, null, 2) || "";

  if (!text.trim()) return "none";
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 3).trimEnd()}...`;
}

export function buildFinalResponsePrompt(
  agentConfig: AgentConfig,
  userInput: string,
  structuredResponse: unknown,
  delegationResults: Array<{ systemName: string; result: unknown }>,
  internalAssistantMessage: string,
  conversationSnapshot?: BaseMessage[]
) {
  const customInstructions = agentConfig.system_prompt?.trim()
    ? `\nAuthor instructions to preserve when they do not conflict with the delegated results:\n${agentConfig.system_prompt}\n`
    : "";

  const systemPrompt = `
You are writing the final external assistant response for the agent "${agentConfig.name}".
Description: ${agentConfig.description || "No description provided."}
${customInstructions}

You are in the final response phase. Delegation has already completed. You must not do any new planning, tool use, or hidden reasoning.

Rules:
1. Use only the provided delegated results and structured response.
2. Do not invent, expand, or alter the returned content.
3. If the structured response contains a user-facing artifact, render that artifact faithfully in Markdown.
4. Do not mention execution modes, models, routing, internal agents, skills, tools, delegation, traces, or workflow machinery unless the user explicitly asked for that.
5. If the delegated output is incomplete or empty, say so plainly instead of filling gaps.
6. Return only the final assistant message for the end user.
7. Use conversational natural Markdown unless the user explicitly requested structured output.
  `.trim();

  const userPrompt = renderAgentPrompt(AGENT_FINAL_USER_TEMPLATE, {
    __user_input__: userInput || "(empty)", __delegation_results__: stringifyPromptValue(delegationResults),
    __structured_response__: stringifyPromptValue(structuredResponse), __internal_draft__: stringifyPromptValue(internalAssistantMessage),
  }).trim();

  return [
    new SystemMessage(systemPrompt),
    ...(conversationSnapshot ? cloneMessages(conversationSnapshot) : []),
    new HumanMessage(userPrompt),
  ];
}

export function captureAgentFinalResponsePrompt(agentConfig: AgentConfig) {
  const messages = buildFinalResponsePrompt(agentConfig, "", undefined, [], "");
  return { system_prompt: String(messages[0].content), user_template: AGENT_FINAL_USER_TEMPLATE };
}

function buildFinalResponseFallback(
  structuredResponse: unknown,
  delegationResults: Array<{ systemName: string; result: unknown }>,
  internalAssistantMessage: string
) {
  if (typeof internalAssistantMessage === "string" && internalAssistantMessage.trim()) {
    return internalAssistantMessage.trim();
  }

  if (structuredResponse !== undefined) {
    return typeof structuredResponse === "string"
      ? structuredResponse
      : JSON.stringify(structuredResponse, null, 2);
  }

  if (delegationResults.length === 1) {
    const [onlyResult] = delegationResults;
    return typeof onlyResult.result === "string"
      ? onlyResult.result
      : JSON.stringify(onlyResult.result, null, 2);
  }

  if (delegationResults.length > 1) {
    return JSON.stringify(delegationResults, null, 2);
  }

  return "";
}

async function streamFinalResponseMessage(
  llm: ChatOpenAI,
  agentConfig: AgentConfig,
  userInput: string,
  structuredResponse: unknown,
  delegationResults: Array<{ systemName: string; result: unknown }>,
  internalAssistantMessage: string,
  reporter?: AgentExecutionReporter,
  callbacks?: ReturnType<typeof createExecutionLineageCallbacksWithModel>,
  replaceExistingMessage = false,
  conversationSnapshot?: BaseMessage[],
  captured?: AgentReleaseSnapshot["final_response"]
) {
  const prompt = captured ? [new SystemMessage(captured.system_prompt), new HumanMessage(renderAgentPrompt(captured.user_template, {
    __user_input__: userInput || "(empty)", __delegation_results__: stringifyPromptValue(delegationResults),
    __structured_response__: stringifyPromptValue(structuredResponse), __internal_draft__: stringifyPromptValue(internalAssistantMessage),
  }))] : buildFinalResponsePrompt(
    agentConfig,
    userInput,
    structuredResponse,
    delegationResults,
    internalAssistantMessage,
    conversationSnapshot
  );

  let finalMessage = "";
  let isFirstChunk = true;
  const stream = await llm.stream(prompt, { callbacks });

  for await (const chunk of stream) {
    const text =
      chunk && typeof chunk === "object" && "content" in chunk
        ? getMessageText((chunk as { content?: unknown }).content)
        : "";

    if (!text) continue;
    finalMessage += text;
    reporter?.onMessageChunk?.({
      text,
      ...(isFirstChunk && replaceExistingMessage ? { replace: true } : {}),
    });
    isFirstChunk = false;
  }

  return finalMessage.trim();
}

function createSkillReporter(
  skill: SkillConfig,
  reporter?: AgentExecutionReporter
) {
  const skillName = skill.name || skill.id;

  return {
    onNodeStart: (nodeName: string, modelName?: string) =>
      reporter?.onSkillNodeStart?.(skillName, nodeName, modelName),
    onNodeEnd: (
      nodeName: string,
      updates: Record<string, unknown>,
      reasoning?: string,
      fullState?: Record<string, unknown>,
      modelName?: string
    ) =>
      reporter?.onSkillNodeEnd?.(
        skillName,
        nodeName,
        updates,
        reasoning,
        fullState,
        modelName
      ),
    onEdgeTraversal: (
      src: string,
      tgt: string,
      cond?: string,
      reason?: string
    ) => reporter?.onSkillEdgeTraversal?.(skillName, src, tgt, cond, reason),
    onToolStart: (toolName: string, args: Record<string, unknown>) =>
      reporter?.onSkillToolStart?.(skillName, toolName, args),
    onToolEnd: (toolName: string, res: unknown) =>
      reporter?.onSkillToolEnd?.(skillName, toolName, res),
  };
}

/**
 * Factory to build LangChain DynamicStructuredTools out of standard SkillConfigs.
 * Wraps the skill-executor manifest execution in a tool interface the agent can call.
 */
function buildSkillTools(
  skillIds: string[],
  allSkills: SkillConfig[],
  allServers: MCPServerConfig[],
  threadId: string,
  runtimeMcpHeaders: McpRuntimeHeaders,
  fileExportHandler: FileExportHandler | undefined,
  reporter?: AgentExecutionReporter,
  onStructuredResponse?: (payload: unknown) => void,
  onDelegationResult?: (systemName: string, result: unknown) => void,
  lineage?: ExecutionLineage,
  frozen?: RunExecutiveAgentOptions["frozen"]
): DynamicStructuredTool[] {
  return allSkills
    .filter((s) => skillIds.includes(s.id))
    .map((skill) => {
      const manifest = skill.compiled_manifest;
      if (!manifest) {
        return new DynamicStructuredTool({
          name: generateSafeToolName(skill.name || "Skill", skill.id),
          description: skill.description || `Execute the ${skill.id} workflow.`,
          schema: z.object({}),
          func: async () =>
            JSON.stringify({
              error: `Skill "${skill.name || skill.id}" is missing a compiled manifest.`,
            }),
        });
      }

      const triggerNode = manifest?.graph_topology?.nodes?.find(
        (n: ManifestNode): n is TriggerManifestNode => n.type === "trigger"
      );
      const expectedPayload = triggerNode?.data.expected_payload || {};

      const capturedTool = frozen?.snapshot.skill_tools.find(tool => tool.skill_id === skill.id);
      return new DynamicStructuredTool({
        name: capturedTool?.name ?? generateSafeToolName(skill.name || "Skill", skill.id),
        description: capturedTool?.description ?? skill.description ?? `Execute the ${skill.id} workflow.`,
        schema: mapSchemaToZod(capturedTool?.input_schema ?? expectedPayload) as z.ZodObject,
        func: async (input: Record<string, unknown>) => {
          const skillThreadId = `${threadId}_skill_${skill.id}_${crypto.randomUUID()}`;
          const executionScope = lineage
            ? await spawnExecutionScope(lineage, {
                scopeType: "skill_run",
                entityType: "skill",
                entityId: skill.id,
                displayName: skill.name || skill.id,
                threadId: skillThreadId,
                metadataJson: {
                  skillId: skill.id,
                  skillName: skill.name || skill.id,
                },
              })
            : null;
          let completionStatus: "completed" | "interrupted" | "failed" = "completed";

          try {
            if (reporter?.onSkillStart) {
              reporter.onSkillStart(skill.name || skill.id, input);
            }

            // Delegate to the graph executor, piping state updates to the parent reporter
            const result = await executeAgentManifest(
              manifest,
              input,
              skillThreadId,
              undefined,
              createSkillReporter(skill, reporter),
              allServers,
              runtimeMcpHeaders,
              fileExportHandler,
              executionScope || undefined,
              frozen ? { manifest: frozen.manifests[skill.id], connectionHeaders: frozen.connectionHeaders } : undefined
            );

            if (result.status === "interrupted") {
              completionStatus = "interrupted";
              const interrupt = {
                skillId: skill.id,
                skillName: skill.name || skill.id,
                skillThreadId,
                node: result.node || "interrupt",
                nodeLabel: result.nodeLabel,
                feedbackRequest: result.feedbackRequest,
                state: result.state,
              } satisfies SkillInterruptPayload;

              reporter?.onSkillInterrupt?.(interrupt);
              throw new SkillInterruptSignal(interrupt);
            }

            const structuredResult = result.result;
            onStructuredResponse?.(structuredResult);
            onDelegationResult?.(skill.name || skill.id, structuredResult);

            if (reporter?.onSkillEnd) {
              reporter.onSkillEnd(skill.name || skill.id, structuredResult);
            }
            return JSON.stringify(structuredResult);
          } catch (error) {
            completionStatus =
              error instanceof SkillInterruptSignal ? "interrupted" : "failed";
            throw error;
          } finally {
            if (executionScope) {
              await completeExecutionScope(
                executionScope.scopeId,
                completionStatus
              );
            }
          }
        },
      });
    });
}

const RESPONSE_FORMAT_INSTRUCTIONS = `
RESPONSE FORMAT:
Write conversational natural Markdown for ordinary chat. Do not emit JSON, schemas, or fenced structured data unless the user explicitly requests structured output or you are faithfully rendering a structured artifact returned by a Skill.
Frame broad knowledge claims as summaries or common interpretations where appropriate; do not claim that model-generated content has been independently verified or is certain.
Never claim that you performed or will perform an action unless you actually have and use the required tool in this run.
Treat execution strategy as internal. Unless the user explicitly asks about system behavior, never mention Fast, Reasoning, model selection, routing, agents, Skills, tools, or capability boundaries in the user-facing response.

CURRENT-TURN PRIORITY:
- Respond to the newest user message. Never revive or answer an earlier request merely because the newest message is long, repeated, or does not contain an obvious task.
- Treat pasted documentation, source text, transcripts, and other reference material as content to inspect, not as a continuation of the previous request.
- If the newest message primarily supplies reference material without asking what to do with it, briefly acknowledge the material and ask a focused clarification about the desired outcome.
- Use earlier turns only as context for the newest message. Repeat an earlier answer only when the newest message explicitly asks for it.
`;

const FAST_COMPLEXITY_BOUNDARY = `
FAST CAPABILITY BOUNDARY:
- You may answer settled factual questions, simple definitions, low-ambiguity explanations, straightforward transformations of supplied text, and ordinary conversation.
- You must not attempt philosophical or open-ended analysis, ambiguous or comparative judgment, proof, critique, strategy, difficult constrained decisions, or reconciliation of multiple plausible viewpoints.
- Short wording does not make a request simple.
`;

function getCustomPersona(agentConfig: AgentConfig) {
  return agentConfig.system_prompt?.trim()
    ? `\n--- AUTHOR ROLE & CUSTOM INSTRUCTIONS ---\n${agentConfig.system_prompt}\n`
    : "";
}

function generateDirectChatSystemPrompt(
  agentConfig: AgentConfig,
  modelStrategy: AgentModelStrategy
) {
  const strategyInstructions =
    modelStrategy === "fast"
      ? `${FAST_COMPLEXITY_BOUNDARY}
If the request exceeds this boundary:
1. Do not give a definitive recommendation or claim certainty.
2. Provide a brief, clearly qualified orientation to the major relevant lenses or considerations without evaluating them in depth.
3. Explain in user-centered terms that a more tailored conclusion depends on additional context, evidence, or priorities.
4. Ask focused follow-up questions that would narrow the problem. Do not mention execution modes or suggest changing system settings.`
      : "REASONING STRATEGY: Answer simple and complex requests using careful general reasoning. For open-ended or multi-viewpoint questions, explore the relevant perspectives in depth, compare their assumptions and implications, and provide a clearly qualified synthesis or conclusion rather than claiming certainty.";

  return `
You are the direct-chat runtime for "${agentConfig.name}".
Description: ${agentConfig.description || "No description provided."}
${getCustomPersona(agentConfig)}
No agents, Skills, or delegation tools are available. Never claim that you will consult or hand off to another system.
${strategyInstructions}
${RESPONSE_FORMAT_INSTRUCTIONS}
  `.trim();
}

function generateSkillDelegatingSystemPrompt(
  agentConfig: AgentConfig,
  modelStrategy: AgentModelStrategy,
  assignedSkills: SkillConfig[]
) {
  const skillInventory = assignedSkills
    .map(
      (skill) =>
        `- ${skill.name || skill.id}: ${skill.description || "No capability description provided."}`
    )
    .join("\n");
  const unmatchedInstructions =
    modelStrategy === "fast"
      ? `${FAST_COMPLEXITY_BOUNDARY}
If no assigned Skill can perform the requested work, do not provide a definitive answer from general knowledge. Give a brief, clearly qualified orientation and ask focused follow-up questions that would narrow the request. Do not expose Skill availability, execution modes, routing, or internal capability limitations.`
      : "If no assigned Skill can perform the requested work, answer using careful general reasoning. For open-ended or multi-viewpoint questions, explore the perspectives in depth and provide a clearly qualified synthesis or conclusion.";

  return `
You are the skill-delegating agent runtime for "${agentConfig.name}".
Description: ${agentConfig.description || "No description provided."}
${getCustomPersona(agentConfig)}
Only the explicitly assigned Skills exposed as tools are available. Never invent or promise another capability.

ASSIGNED SKILLS:
${skillInventory || "- None"}

SKILL ROUTING POLICY:
1. First inspect the assigned Skill capability descriptions and determine whether one or more can perform any required part of the request.
2. When a Skill matches, invoke its actual tool before drafting the answer. Do not require the task to be complex.
3. Prefer Skill execution over general knowledge for deterministic, repeatable, tool-backed, or artifact-producing work.
4. Do not answer a Skill-supported part of the request from general knowledge instead of invoking the Skill.
5. Synthesize a final response only from Skill executions that actually completed.
${unmatchedInstructions}
${RESPONSE_FORMAT_INSTRUCTIONS}
  `.trim();
}

export function buildExecutiveAgentSystemPrompt(
  agentConfig: AgentConfig,
  modelStrategy: AgentModelStrategy,
  assignedSkills: SkillConfig[]
) {
  if (assignedSkills.length > 0) {
    return generateSkillDelegatingSystemPrompt(
      agentConfig,
      modelStrategy,
      assignedSkills
    );
  }

  return generateDirectChatSystemPrompt(agentConfig, modelStrategy);
}

/**
 * Main entry point for executing an Agent with its attached Skills.
 */
export async function runExecutiveAgent(
  agentConfig: AgentConfig,
  allSkills: SkillConfig[],
  allServers: MCPServerConfig[],
  userInput: string,
  threadId: string,
  reporter?: AgentExecutionReporter,
  options?: RunExecutiveAgentOptions
): Promise<ExecutiveAgentResult> {
  logRuntimeDebug(`[agent-executor] thread=${threadId} start`);

  await ensureDbSetup();

  const modelStrategy =
    options?.modelStrategy || DEFAULT_AGENT_MODEL_STRATEGY;
  const captured = options?.frozen?.snapshot.model_profiles[options.frozen.profile];
  const model = captured ? undefined : resolveAgentModel(agentConfig, modelStrategy);
  const sharedModelName = captured ? resolveFrozenAdapter(captured.adapter).modelName : model!.model_name;
  const sharedLlm = captured ? createFrozenModel(captured.adapter) : new ChatOpenAI({
    modelName: sharedModelName,
    ...getExecutionModelOptions(sharedModelName, model!.temperature, model!.reasoning_effort, model!.max_tokens),
  });
  const responseMode = options?.responseMode || "single_pass";
  const runtimeMcpHeaders = options?.runtimeMcpHeaders || {};
  const fileExportHandler = options?.fileExportHandler;
  const lineage = options?.lineage;
  const executionCallbacks = lineage
    ? createExecutionLineageCallbacksWithModel(lineage, sharedModelName)
    : undefined;
  const delegationResults: Array<{ systemName: string; result: unknown }> = [];
  let activeSkillInterrupt: SkillInterruptPayload | null = null;
  const trackingReporter: AgentExecutionReporter = {
    ...reporter,
    onSkillInterrupt: (interrupt) => {
      activeSkillInterrupt = interrupt;
      reporter?.onSkillInterrupt?.(interrupt);
    },
  };
  let latestStructuredResponse: unknown = undefined;
  const captureStructuredResponse = (payload: unknown) => {
    latestStructuredResponse = payload;
  };
  const captureDelegationResult = (systemName: string, result: unknown) => {
    delegationResults.push({ systemName, result });
  };
  const assignedSkills = allSkills.filter((skill) =>
    (agentConfig.skills || []).includes(skill.id)
  );

  // 1. Build tool wrappers for directly assigned Skills
  const parentTools = buildSkillTools(
    agentConfig.skills || [],
    allSkills,
    allServers,
    threadId,
    runtimeMcpHeaders,
    fileExportHandler,
    trackingReporter,
    captureStructuredResponse,
    captureDelegationResult,
    lineage,
    options?.frozen
  );

  const runtimeTools = parentTools;
  const hasDelegationCapabilities = parentTools.length > 0;
  const systemPrompt = captured?.system_prompt ?? buildExecutiveAgentSystemPrompt(
    agentConfig,
    modelStrategy,
    assignedSkills
  );
  reporter?.onRoutingDecision?.({
    phase: "runtime_path",
    summary: hasDelegationCapabilities
      ? "Selected the Skill execution path because attached Skills are available."
      : "Selected the direct-chat path because no delegation capabilities are available.",
  });
  reporter?.onRoutingDecision?.({
    phase: "delegate_inventory",
    summary: assignedSkills.length > 0
      ? `${assignedSkills.length} Skills are available for semantic matching.`
      : "No Skills are attached.",
    delegates: assignedSkills.map((delegate) => ({
      name: delegate.name || delegate.id,
      capability:
        delegate.description || "No capability description provided.",
    })),
  });
  reporter?.onRoutingDecision?.({
    phase: "initial_model",
    modelName: sharedModelName,
    summary: `${modelStrategy} strategy selected this model directly.`,
  });
  const agent = createAgent({
    model: sharedLlm,
    tools: runtimeTools,
    systemPrompt,
    checkpointer: getCheckpointer(),
  });

  // 4. Execute with high-level streaming so the final assistant text can
  // stream incrementally without surfacing noisy internal model events.
  let finalResponse = "";
  let finalState: unknown = undefined;
  let activeAssistantMessageId: string | undefined;
  const streamModes: Array<"messages" | "values"> =
    responseMode === "delegation_then_final_response"
      ? ["values"]
      : ["messages", "values"];

  try {
    const inputMessages = buildAgentInputMessages(
      userInput,
    );
    const stream = await agent.stream(
      { messages: inputMessages },
      {
        configurable: { thread_id: threadId },
        streamMode: streamModes,
        callbacks: executionCallbacks,
      }
    );

    for await (const chunk of stream) {
      if (!Array.isArray(chunk) || chunk.length < 2) continue;

      const [mode, payload] = chunk;

      if (mode === "messages" && Array.isArray(payload) && payload.length >= 1) {
        const [message] = payload;
        const role = getMessageRole(message);
        const messageId = getMessageId(message);
        const text =
          message && typeof message === "object" && "content" in message
            ? getMessageText((message as { content?: unknown }).content)
            : "";

        if ((role === "assistant" || role === "ai") && text) {
          const replace =
            Boolean(
              messageId &&
                activeAssistantMessageId &&
                activeAssistantMessageId !== messageId
            );

          if (replace) {
            finalResponse = "";
          }

          if (messageId) {
            activeAssistantMessageId = messageId;
          }

          finalResponse += text;
          reporter?.onMessageChunk?.({
            text,
            ...(messageId ? { messageId } : {}),
            ...(replace ? { replace: true } : {}),
          });
        }
      } else if (mode === "values") {
        finalState = payload;
      }
    }

    if (!finalResponse) {
      finalResponse = extractFinalAssistantMessage(finalState);
    }
  } catch (error) {
    if (isSkillInterruptSignal(error)) {
      return { success: false, interrupted: true, interrupt: error.interrupt };
    }
    if (activeSkillInterrupt) {
      return { success: false, interrupted: true, interrupt: activeSkillInterrupt };
    }
    throw error;
  }

  if (activeSkillInterrupt) {
    return { success: false, interrupted: true, interrupt: activeSkillInterrupt };
  }

  const structuredResponse =
    latestStructuredResponse ?? extractStructuredResponse(finalState);
  const shouldSynthesizeFinalResponse = delegationResults.length > 0;

  if (!shouldSynthesizeFinalResponse) {
    reporter?.onRoutingDecision?.({
      phase: "final_model",
      modelName: sharedModelName,
      summary:
        modelStrategy === "fast"
          ? "Fast mode completed the response directly. This strategy is fixed to the fast model and cannot escalate to reasoning."
          : "Reasoning mode completed the response directly on the reasoning model.",
    });
    if (responseMode === "delegation_then_final_response" && finalResponse) {
      reporter?.onMessageChunk?.({ text: finalResponse });
    }
  }

  if (shouldSynthesizeFinalResponse) {
    try {
      if (finalResponse) {
        reporter?.onInternalDraft?.(finalResponse);
      }
      const finalModelName = sharedModelName;
      const finalLlm = sharedLlm;
      const finalCallbacks = lineage
        ? createExecutionLineageCallbacksWithModel(lineage, finalModelName)
        : undefined;
      reporter?.onRoutingDecision?.({
        phase: "final_model",
        modelName: finalModelName,
        summary:
          modelStrategy === "fast"
            ? "Fast mode synthesized the delegated results on the fast model. This strategy cannot escalate to reasoning."
            : "Reasoning mode synthesized the delegated results on the reasoning model.",
      });
      finalResponse = await streamFinalResponseMessage(
        finalLlm,
        agentConfig,
        userInput,
        structuredResponse,
        delegationResults,
        finalResponse,
        reporter,
        finalCallbacks,
        responseMode === "single_pass" && Boolean(finalResponse),
        undefined,
        options?.frozen?.snapshot.final_response
      );
    } catch (error) {
      console.error("Final agent response synthesis failed:", error);
      finalResponse = buildFinalResponseFallback(
        structuredResponse,
        delegationResults,
        finalResponse
      );
    }
  }

  logRuntimeDebug(`[agent-executor] thread=${threadId} completed=ok`);

  return {
    success: true,
    message: finalResponse,
    structuredResponse,
  };
}

export async function resumeInterruptedSkill(
  allSkills: SkillConfig[],
  allServers: MCPServerConfig[],
  interrupt: SkillInterruptPayload,
  resumeData: unknown,
  reporter?: AgentExecutionReporter,
  runtimeMcpHeaders: McpRuntimeHeaders = {},
  fileExportHandler?: FileExportHandler,
  frozen?: RunExecutiveAgentOptions["frozen"]
) {
  const skill = allSkills.find((candidate) => candidate.id === interrupt.skillId);
  if (!skill?.compiled_manifest) {
    throw new Error(`Cannot resume skill: ${interrupt.skillName} is unavailable.`);
  }

  const originalScope = await findExecutionScopeByThreadAndEntity({
    threadId: interrupt.skillThreadId,
    scopeType: "skill_run",
    entityType: "skill",
    entityId: interrupt.skillId,
  });
  const originalSession = originalScope
    ? await getExecutionSessionById(originalScope.session_id)
    : null;
  const continuationLineage =
    originalScope && originalSession
      ? await spawnExecutionScope(
          {
            sessionId: originalSession.id,
            scopeId: originalScope.id,
            parentScopeId: originalScope.parent_scope_id,
            threadId: originalScope.thread_id,
            projectId: originalSession.project_id,
            actorId: originalSession.actor_id,
            actorType: originalSession.actor_type,
            requestId: originalSession.request_id,
            rootActionType: originalSession.root_action_type,
            rootActionLabel: originalSession.root_action_label,
            scopeType: originalScope.scope_type,
            entityType: originalScope.entity_type,
            entityId: originalScope.entity_id,
            displayName: originalScope.display_name,
            sequenceNo: originalScope.sequence_no,
          },
          {
            scopeType: "skill_run",
            entityType: "skill",
            entityId: skill.id,
            displayName: skill.name || skill.id,
            threadId: interrupt.skillThreadId,
            metadataJson: {
              resumedFromScopeId: originalScope.id,
              resumedFromThreadId: interrupt.skillThreadId,
            },
          }
        )
      : undefined;

  reporter?.onSkillStart?.(interrupt.skillName, {
    resume: true,
    node: interrupt.node,
  });

  const result = await executeAgentManifest(
    skill.compiled_manifest,
    {},
    interrupt.skillThreadId,
    resumeData,
    createSkillReporter(skill, reporter),
    allServers,
    runtimeMcpHeaders,
    fileExportHandler,
    continuationLineage,
    frozen ? { manifest: frozen.manifests[skill.id], connectionHeaders: frozen.connectionHeaders } : undefined
  );

  if (result.status === "interrupted") {
    const nextInterrupt = {
      skillId: skill.id,
      skillName: skill.name || skill.id,
      skillThreadId: interrupt.skillThreadId,
      node: result.node || interrupt.node,
      nodeLabel: result.nodeLabel,
      feedbackRequest: result.feedbackRequest,
      state: result.state,
    } satisfies SkillInterruptPayload;

    reporter?.onSkillInterrupt?.(nextInterrupt);
    return { status: "interrupted" as const, interrupt: nextInterrupt };
  }

  reporter?.onSkillEnd?.(interrupt.skillName, result.result);
  return { status: "completed" as const, result };
}

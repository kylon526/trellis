"use client";

import { releaseConnectionHeaders, releaseHeaderInputs, type ReleaseTestTarget } from "../release-target";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { useState, useRef, useEffect } from "react";
import {
  Send,
  Bot,
  Loader2,
  CheckCircle2,
  Network,
  Check,
  Copy,
  Settings2,
  ChevronDown,
  MessageSquarePlus,
} from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import type {
  AgentConfig,
  SkillConfig,
} from "@/src/features/authoring";
import type { MCPServerConfig } from "@/src/features/capabilities";
import { v4 as uuidv4 } from "uuid";
import { RecursiveJsonViewer } from "@/src/components/shared/json-tools/RecursiveJsonViewer";
import {
  LinkifiedText,
  rehypeLinkify,
} from "@/src/components/shared/LinkifiedText";
import {
  buildMcpRuntimeRequestHeaders,
  getAssignedSkillIds,
  getSkillsMcpHeaderInputs,
  type RuntimeMcpHeaderInput,
} from "./mcp-runtime-headers";
import { WORKSTATION_BUTTON_CLASS } from "@/src/features/resources/ui";
import {
  PLAYGROUND_COMPOSER_BAR_CLASS,
  PLAYGROUND_COMPOSER_CLASS,
  PLAYGROUND_COMPOSER_INPUT_CLASS,
  PLAYGROUND_SEND_BUTTON_CLASS,
  PLAYGROUND_TRACE_HEADING_CLASS,
  PLAYGROUND_TRACE_PRE_CLASS,
  PLAYGROUND_TRACE_WELL_CLASS,
  PlaygroundEdgeTraversal,
  PlaygroundEmptyHistory,
  PlaygroundErrorBanner,
  PlaygroundHeader,
  PlaygroundMcpHeaders,
  PlaygroundMessage,
  PlaygroundNodeCard,
  PlaygroundProcessing,
  PlaygroundTraceChip,
  PlaygroundTraceLabel,
  PlaygroundTracePanel,
} from "./PlaygroundChrome";
import { usePersistedMcpRuntimeHeaderValues } from "./use-persisted-mcp-runtime-header-values";

type MarkdownCodeProps = ComponentPropsWithoutRef<"code"> & {
  inline?: boolean;
};

const getErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const isUserHistoryMessage = (content: string) => content.startsWith("**User:**");

const getMarkdownComponents = (linkClassName: string): Components => ({
  p: (props) => (
    <p className="mb-3 leading-relaxed text-slate-700 last:mb-0" {...props} />
  ),
  ul: (props) => (
    <ul className="mb-3 list-disc space-y-1.5 pl-5 text-slate-700" {...props} />
  ),
  ol: (props) => (
    <ol className="mb-3 list-decimal space-y-1.5 pl-5 text-slate-700" {...props} />
  ),
  li: (props) => <li className="pl-1" {...props} />,
  h1: (props) => (
    <h1 className="mb-3 mt-5 text-pane-title font-[650] text-slate-900 first:mt-0" {...props} />
  ),
  h2: (props) => (
    <h2 className="mb-2.5 mt-4 text-pane-section font-[650] text-slate-900 first:mt-0" {...props} />
  ),
  h3: (props) => (
    <h3 className="mb-2 mt-3.5 text-pane-body font-semibold text-slate-900 first:mt-0" {...props} />
  ),
  strong: (props) => <strong className="font-semibold text-slate-900" {...props} />,
  a: (props) => (
    <a
      className={`${linkClassName} font-medium underline underline-offset-2`}
      {...props}
      target="_blank"
      rel="noopener noreferrer"
    />
  ),
  blockquote: (props) => (
    <blockquote
      className="mb-3 rounded-r-[7px] border-l-2 border-slate-300 bg-slate-50 py-1.5 pl-3 italic text-slate-600"
      {...props}
    />
  ),
  code: ({ className, children, ...props }: MarkdownCodeProps) => {
    const isInline = !className;
    return isInline ? (
      <code
        className="rounded-[5px] border border-slate-200 bg-slate-100 px-1 py-px font-mono text-pane-meta text-slate-800"
        {...props}
      >
        {typeof children === "string" ? (
          <LinkifiedText text={children} />
        ) : (
          children
        )}
      </code>
    ) : (
      <pre className="app-scrollbar mb-3 mt-2 overflow-x-auto rounded-[7px] border border-slate-200 bg-slate-50 p-3 font-mono text-pane-meta leading-relaxed text-slate-800">
        <code className={className} {...props}>
          {typeof children === "string" ? (
            <LinkifiedText text={children} />
          ) : (
            children
          )}
        </code>
      </pre>
    );
  },
});

type HistoryEvent =
  | { type: "message"; content: string; messageId?: string }
  | { type: "internal_draft"; draft: string }
  | {
      type: "routing_decision";
      phase: string;
      summary: string;
      modelName?: string;
      reason?: string;
      delegates?: Array<{ name: string; capability: string }>;
    }
  | { type: "final_result"; result: unknown }
  | { type: "skill_start"; skillName: string; args: Record<string, unknown> }
  | { type: "skill_end"; skillName: string; result: unknown }
  | {
      type: "skill_node_start";
      skillName: string;
      nodeId: string;
      modelName?: string;
    }
  | {
      type: "skill_node_end";
      skillName: string;
      nodeId: string;
      updates: Record<string, unknown>;
      fullState?: Record<string, unknown>;
      modelName?: string;
    }
  | {
      type: "skill_edge_traversal";
      skillName: string;
      source: string;
      target: string;
      condition?: string;
      reasoning?: string;
    }
  | {
      type: "skill_tool_start";
      skillName: string;
      toolName: string;
      args: Record<string, unknown>;
    }
  | {
      type: "skill_tool_end";
      skillName: string;
      toolName: string;
      result: unknown;
    };

type PendingSkillInterrupt = {
  runId?: string;
  interruptId?: string;
  skillId: string;
  skillName: string;
  skillThreadId: string;
  node: string;
  nodeLabel?: string;
  feedbackRequest?: string;
  state?: Record<string, unknown>;
};

type AssistantChunkPayload =
  | string
  | {
      text: string;
      messageId?: string;
      replace?: boolean;
    };

type RunMode = "standard" | "debug" | "verbose";
type ModelStrategy = "fast" | "reasoning";

const RUN_MODE_OPTIONS: Array<{
  id: RunMode;
  label: string;
  description: string;
}> = [
  {
    id: "standard",
    label: "Standard",
    description: "Show only the Agent assistant message.",
  },
  {
    id: "debug",
    label: "Debug",
    description:
      "Show the assistant message, delegations, and final structured outputs.",
  },
  {
    id: "verbose",
    label: "Verbose",
    description: "Show every delegation, handoff, and state checkpoint.",
  },
];

const MODEL_STRATEGY_OPTIONS: Array<{
  id: ModelStrategy;
  label: string;
  description: string;
}> = [
  {
    id: "fast",
    label: "Fast",
    description: "Use the configured Agent model without reasoning.",
  },
  {
    id: "reasoning",
    label: "Reasoning",
    description: "Use the configured Agent model and its captured or saved reasoning settings.",
  },
];

const shouldRenderSkillBoundary = (runMode: RunMode, verboseOnly = false) => {
  if (runMode === "standard") return false;
  if (runMode === "debug") return !verboseOnly;
  return true;
};

interface AgentPlaygroundProps {
  config: AgentConfig;
  apiEndpoint?: string;
  accent?: "agent";
  showRunModeToggle?: boolean;
  defaultRunMode?: RunMode;
  isOpen?: boolean;
  onClose: () => void;
  returnLabel?: string;
  headerLeading?: ReactNode;
  releaseTarget?: ReleaseTestTarget;
}

const accentClasses = {
  agent: {
    link: "text-[var(--entity-700)]",
    iconText: "text-[var(--entity-600)]",
  },
};

export const AgentPlayground = ({
  config,
  apiEndpoint,
  accent = "agent",
  showRunModeToggle = false,
  defaultRunMode = "standard",
  isOpen = true,
  onClose,
  returnLabel = "Return to editor",
  headerLeading,
  releaseTarget,
}: AgentPlaygroundProps) => {
  const [input, setInput] = useState("");
  const [isSimulating, setIsSimulating] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEvent[]>([]);
  const [activeModel, setActiveModel] = useState<string | null>(null);
  const [pendingSkillInterrupt, setPendingSkillInterrupt] =
    useState<PendingSkillInterrupt | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [threadId, setThreadId] = useState(() => uuidv4());
  const [isCopied, setIsCopied] = useState(false);
  const [runMode, setRunMode] = useState<RunMode>(defaultRunMode);
  const [modelStrategy, setModelStrategy] =
    useState<ModelStrategy>("reasoning");
  const [isRunConfigOpen, setIsRunConfigOpen] = useState(false);
  const runConfigRef = useRef<HTMLDivElement>(null);
  const [mcpHeaderInputs, setMcpHeaderInputs] = useState<
    RuntimeMcpHeaderInput[]
  >([]);
  const {
    values: mcpHeaderValues,
    setValue: setMcpHeaderValue,
  } = usePersistedMcpRuntimeHeaderValues(accent, config.id, mcpHeaderInputs);
  const [isMcpHeadersMinimized, setIsMcpHeadersMinimized] = useState(false);
  const theme = accentClasses[accent];
  const markdownComponents = getMarkdownComponents(theme.link);
  const selectedRunMode =
    RUN_MODE_OPTIONS.find((option) => option.id === runMode) ||
    RUN_MODE_OPTIONS[0];
  const selectedModelStrategy =
    MODEL_STRATEGY_OPTIONS.find((option) => option.id === modelStrategy) ||
    MODEL_STRATEGY_OPTIONS[0];

  useEffect(() => () => activeRequest.current?.abort(), []);

  useEffect(() => {
    if (isOpen) inputRef.current?.focus();
  }, [isOpen]);

  useEffect(() => {
    if (!isRunConfigOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!runConfigRef.current?.contains(event.target as Node)) {
        setIsRunConfigOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsRunConfigOpen(false);
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isRunConfigOpen]);

  const resetPlaygroundSession = () => {
    setHistory([]);
    setError(null);
    setActiveModel(null);
    setPendingSkillInterrupt(null);
    setIsCopied(false);
    setThreadId(uuidv4());
  };

  const handleNewChat = () => {
    resetPlaygroundSession();
    setInput("");
    setIsRunConfigOpen(false);
  };

  const handleRunModeChange = (nextMode: RunMode) => {
    if (!showRunModeToggle || isSimulating || nextMode === runMode) return;
    setRunMode(nextMode);
    resetPlaygroundSession();
  };

  const handleModelStrategyChange = (nextStrategy: ModelStrategy) => {
    if (!showRunModeToggle || isSimulating || nextStrategy === modelStrategy)
      return;
    setModelStrategy(nextStrategy);
    resetPlaygroundSession();
  };

  const projectId = config.project_id || "";
  const assignedSkillIdsKey =
    "skills" in config && Array.isArray(config.skills)
      ? config.skills.join("|")
      : "";

  useEffect(() => {
    let cancelled = false;

    const loadMcpHeaderInputs = async () => {
      if (!isOpen) return;
      if (releaseTarget) { setMcpHeaderInputs(releaseHeaderInputs(releaseTarget)); return; }

      if (!projectId) {
        setMcpHeaderInputs([]);
        return;
      }

      try {
        const skillsPromise = fetch(`/api/skills?projectId=${projectId}`).then(
          (response) => response.json()
        );
        const serversPromise = fetch(`/api/mcp-servers?projectId=${projectId}`).then(
          (response) => response.json()
        );
        const [skillsPayload, serversPayload] = await Promise.all([
          skillsPromise,
          serversPromise,
        ]);

        if (cancelled) return;

        const skills = Array.isArray(skillsPayload.skills)
          ? (skillsPayload.skills as SkillConfig[])
          : [];
        const servers = Array.isArray(serversPayload.servers)
          ? (serversPayload.servers as MCPServerConfig[])
          : [];
        const assignedSkillIds = getAssignedSkillIds(config);
        const assignedSkills = skills.filter((skill) =>
          assignedSkillIds.has(skill.id)
        );

        setMcpHeaderInputs(getSkillsMcpHeaderInputs(assignedSkills, servers));
      } catch (error) {
        console.error("Failed to load MCP header inputs:", error);
        if (!cancelled) setMcpHeaderInputs([]);
      }
    };

    void loadMcpHeaderInputs();

    return () => {
      cancelled = true;
    };
  }, [assignedSkillIdsKey, config, isOpen, projectId, releaseTarget]);

  const appendTraceEvent = (event: Exclude<HistoryEvent, { type: "message" }>) => {
    setHistory((prev) => {
      const assistantMessage = prev.at(-1);

      if (
        assistantMessage?.type === "message" &&
        !isUserHistoryMessage(assistantMessage.content)
      ) {
        return [...prev.slice(0, -1), event, assistantMessage];
      }

      return [...prev, event];
    });
  };

  const appendAssistantChunk = (chunk: AssistantChunkPayload) => {
    const payload =
      typeof chunk === "string"
        ? { text: chunk }
        : {
            text: chunk.text,
            messageId: chunk.messageId,
            replace: chunk.replace,
          };

    setHistory((prev) => {
      const assistantMessage = prev.at(-1);

      if (
        assistantMessage?.type === "message" &&
        !isUserHistoryMessage(assistantMessage.content)
      ) {
        if (payload.replace) {
          return [
            ...prev.slice(0, -1),
            {
              ...assistantMessage,
              content: payload.text,
              ...(payload.messageId ? { messageId: payload.messageId } : {}),
            },
          ];
        }

        const shouldAppendToCurrentMessage = payload.messageId
          ? assistantMessage.messageId === payload.messageId
          : true;

        if (!shouldAppendToCurrentMessage) {
          return [
            ...prev,
            {
              type: "message",
              content: payload.text,
              ...(payload.messageId ? { messageId: payload.messageId } : {}),
            },
          ];
        }

        return [
          ...prev.slice(0, -1),
          {
            ...assistantMessage,
            content: assistantMessage.content + payload.text,
            ...(payload.messageId ? { messageId: payload.messageId } : {}),
          },
        ];
      }

      return [
        ...prev,
        {
          type: "message",
          content: payload.text,
          ...(payload.messageId ? { messageId: payload.messageId } : {}),
        },
      ];
    });
  };

  const appendFinalAssistantMessage = (message: unknown) => {
    if (typeof message !== "string" || !message.trim()) return;

    setHistory((prev) => {
      const assistantMessage = prev.at(-1);

      if (
        assistantMessage?.type === "message" &&
        !isUserHistoryMessage(assistantMessage.content)
      ) {
        // The terminal result may be a complete fallback after streaming failed.
        return [...prev.slice(0, -1), { ...assistantMessage, content: message.trim() }];
      }

      return [...prev, { type: "message", content: message.trim() }];
    });
  };

  const handleCopyTrace = async () => {
    let trace = "## Execution Trace\n\n";

    if (showRunModeToggle) {
      trace += `**Run Mode:** ${runMode}\n\n`;
      trace += `**Model Strategy:** ${modelStrategy}\n\n`;
    }

    history.forEach((h) => {
      if (h.type === "message") {
        trace += `${h.content}\n\n`;
      } else if (h.type === "internal_draft") {
        trace += `**Internal Draft**\n\n${h.draft}\n\n`;
      } else if (h.type === "routing_decision") {
        trace += `**Routing Decision — ${h.phase}:** ${h.summary}\n`;
        if (h.modelName) trace += `Model: ${h.modelName}\n`;
        if (h.reason) trace += `Reason: ${h.reason}\n`;
        if (h.delegates?.length) {
          trace += `Available delegates:\n${h.delegates
            .map(
              (delegate) =>
                `- ${delegate.name}: ${delegate.capability}`
            )
            .join("\n")}\n`;
        }
        trace += "\n";
      } else if (h.type === "final_result") {
        trace += `**Final Structured Response**\n`;
        trace += `\`\`\`json\n${JSON.stringify(h.result, null, 2)}\n\`\`\`\n\n`;
      } else if (h.type === "skill_start") {
        trace += `**Executing System:** ${h.skillName}\n`;
        trace += `Arguments:\n\`\`\`json\n${JSON.stringify(h.args, null, 2)}\n\`\`\`\n\n`;
      } else if (h.type === "skill_end") {
        trace += `**System Completed:** ${h.skillName}\n`;
        trace += `Result:\n\`\`\`json\n${JSON.stringify(h.result, null, 2)}\n\`\`\`\n\n`;
      } else if (h.type === "skill_node_start") {
        trace += `**Node Started:** ${h.nodeId} (in ${h.skillName})\n`;
        if (h.modelName) trace += `Model Used: ${h.modelName}\n`;
        trace += `\n`;
      } else if (h.type === "skill_node_end") {
        trace += `**Node Completed:** ${h.nodeId} (in ${h.skillName})\n`;
        if (h.modelName) trace += `Model Used: ${h.modelName}\n`;
        trace += `State Updates:\n\`\`\`json\n${JSON.stringify(h.updates, null, 2)}\n\`\`\`\n\n`;
      } else if (h.type === "skill_edge_traversal") {
        trace += `**Edge Traversal:** ${h.source} -> ${h.target}\n`;
        if (h.condition) trace += `Condition: "${h.condition}"\n`;
        if (h.reasoning) trace += `Reasoning: ${h.reasoning}\n`;
        trace += `\n`;
      } else if (h.type === "skill_tool_start") {
        trace += `**Tool Started:** ${h.toolName}\n`;
        trace += `Arguments:\n\`\`\`json\n${JSON.stringify(h.args, null, 2)}\n\`\`\`\n\n`;
      } else if (h.type === "skill_tool_end") {
        trace += `**Tool Completed:** ${h.toolName}\n`;
        trace += `Result:\n\`\`\`json\n${JSON.stringify(h.result, null, 2)}\n\`\`\`\n\n`;
      }
    });

    try {
      await navigator.clipboard.writeText(trace);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy trace", err);
    }
  };

  useEffect(() => {
    if (scrollRef.current)
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [history]);

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!input.trim() || isSimulating) return;

    setError(null);
    const displayContent = input.trim();
    const resumeInterrupt = pendingSkillInterrupt;

    setHistory((prev) => [
      ...prev,
      { type: "message", content: `**User:** ${displayContent}` },
    ]);
    setInput("");
    setPendingSkillInterrupt(null);
    setIsSimulating(true);
    const controller = new AbortController();
    activeRequest.current = controller;

    let receivedExecutionStream = false;
    try {
      const response = await fetch(releaseTarget?.endpoint ?? apiEndpoint ?? "/api/agents/simulate", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          ...(releaseTarget ? {} : buildMcpRuntimeRequestHeaders(mcpHeaderValues)),
        },
        body: JSON.stringify(releaseTarget ? {
          threadId, model_strategy: modelStrategy,
          mcpHeaders: releaseConnectionHeaders(releaseTarget, mcpHeaderValues),
          ...(resumeInterrupt ? { resume: { runId: resumeInterrupt.runId, interruptId: resumeInterrupt.interruptId, data: displayContent } } : { input: displayContent }),
        } : {
          config,
          input: resumeInterrupt ? "" : displayContent,
          thread_id: threadId,
          ...(showRunModeToggle ? { visibility: runMode } : {}),
          ...(showRunModeToggle ? { model_strategy: modelStrategy } : {}),
          ...(resumeInterrupt
            ? {
                resume_skill_interrupt: {
                  interrupt: resumeInterrupt,
                  resumeData: displayContent,
                },
              }
            : {}),
        }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : typeof payload?.error?.message === "string" ? payload.error.message
            : `Simulation request failed (${response.status}). Please try again.`
        );
      }
      if (!response.headers.get("content-type")?.includes("text/event-stream")) {
        throw new Error("Simulation returned an unexpected response. Please try again.");
      }
      receivedExecutionStream = true;
      if (!response.body) throw new Error("No readable stream available");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let receivedResult = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() || "";

        for (const part of parts) {
          if (part.startsWith("data: ")) {
            const dataStr = part.slice(6);
            if (!dataStr.trim()) continue;

            const event = JSON.parse(dataStr);

            if (event.type === "chunk") {
              appendAssistantChunk(event.chunk);
            } else if (event.type === "internal_draft") {
              appendTraceEvent({
                type: "internal_draft",
                draft: event.draft,
              });
            } else if (event.type === "routing_decision") {
              appendTraceEvent({
                type: "routing_decision",
                phase: event.decision.phase,
                summary: event.decision.summary,
                modelName: event.decision.modelName,
                reason: event.decision.reason,
                delegates: event.decision.delegates,
              });
            } else if (event.type === "skill_start") {
              if (!shouldRenderSkillBoundary(runMode)) {
                continue;
              }
              appendTraceEvent({
                type: "skill_start",
                skillName: event.skillName,
                args: event.args,
              });
            } else if (event.type === "skill_end") {
              if (!shouldRenderSkillBoundary(runMode)) {
                continue;
              }
              setActiveModel(null);
              appendTraceEvent({
                type: "skill_end",
                skillName: event.skillName,
                result: event.result,
              });
            } else if (event.type === "skill_node_start") {
              if (!shouldRenderSkillBoundary(runMode, true)) {
                continue;
              }
              setActiveModel(event.modelName || null);
              appendTraceEvent({
                type: "skill_node_start",
                skillName: event.skillName,
                nodeId: event.nodeId,
                modelName: event.modelName,
              });
            } else if (event.type === "skill_node_end") {
              if (!shouldRenderSkillBoundary(runMode, true)) {
                continue;
              }
              setActiveModel(null);
              appendTraceEvent({
                type: "skill_node_end",
                skillName: event.skillName,
                nodeId: event.nodeId,
                updates: event.updates,
                fullState: event.fullState,
                modelName: event.modelName,
              });
            } else if (event.type === "skill_edge_traversal") {
              if (!shouldRenderSkillBoundary(runMode, true)) {
                continue;
              }
              appendTraceEvent({
                type: "skill_edge_traversal",
                skillName: event.skillName,
                source: event.source,
                target: event.target,
                condition: event.condition,
                reasoning: event.reasoning,
              });
            } else if (event.type === "skill_tool_start") {
              if (!shouldRenderSkillBoundary(runMode, true)) {
                continue;
              }
              appendTraceEvent({
                type: "skill_tool_start",
                skillName: event.skillName,
                toolName: event.toolName,
                args: event.args,
              });
            } else if (event.type === "skill_tool_end") {
              if (!shouldRenderSkillBoundary(runMode, true)) {
                continue;
              }
              appendTraceEvent({
                type: "skill_tool_end",
                skillName: event.skillName,
                toolName: event.toolName,
                result: event.result,
              });
            } else if (event.type === "skill_interrupt") {
              receivedResult = true;
              const interrupt = { ...event.interrupt, ...(releaseTarget ? { runId: event.runId, interruptId: event.interruptId } : {}) } as PendingSkillInterrupt;
              const nodeName = interrupt.nodeLabel || interrupt.node;
              const feedbackRequest = interrupt.feedbackRequest?.trim();
              setActiveModel(null);
              setPendingSkillInterrupt(interrupt);
              setHistory((prev) => [
                ...prev,
                {
                  type: "message",
                  content: feedbackRequest
                    ? `Skill **${interrupt.skillName}** is waiting for human input at node \`${nodeName}\`.\n\n${feedbackRequest}`
                    : `Skill **${interrupt.skillName}** is waiting for human input at node \`${nodeName}\`. Reply with the requested feedback to continue.`,
                },
              ]);
            } else if (event.type === "final" || event.type === "done") {
              receivedResult = true;
              setActiveModel(null);
              appendFinalAssistantMessage(event.message);

              const shouldShowStructuredResponse =
                !showRunModeToggle || runMode !== "standard";

              if (
                shouldShowStructuredResponse &&
                event.structuredResponse != null
              ) {
                setHistory((prev) => [
                  ...prev,
                  { type: "final_result", result: event.structuredResponse },
                ]);
              }
            } else if (event.type === "error") {
              setActiveModel(null);
              throw new Error(event.error);
            }
          }
        }
      }
      if (!receivedResult) {
        throw new Error("Simulation ended before a result was received. Please try again.");
      }
    } catch (err: unknown) {
      if (controller.signal.aborted) return;
      if (releaseTarget && receivedExecutionStream) {
        setPendingSkillInterrupt(null);
        setThreadId(uuidv4());
      } else if (resumeInterrupt) setPendingSkillInterrupt(resumeInterrupt);
      setError(getErrorMessage(err));
      setHistory((prev) => [
        ...prev,
        { type: "message", content: "❌ Execution failed." },
      ]);
    } finally {
      controller.abort();
      activeRequest.current = null;
      setActiveModel(null);
      setIsSimulating(false);
    }
  };

  return (
    <div
      data-testid="agent-playground-panel"
      className="relative flex h-full min-w-0 flex-col bg-slate-50/60"
    >
      <PlaygroundHeader
        backLabel={returnLabel}
        backTestId="agent-playground-close"
        onBack={onClose}
        leading={headerLeading ?? (
          <h2 className="flex min-w-0 items-center gap-2 whitespace-nowrap text-pane-section font-[650] text-slate-900">
            <Bot aria-hidden="true" className={`h-4 w-4 shrink-0 ${theme.iconText}`} /> Playground
          </h2>
        )}
        actions={
          <>
            {showRunModeToggle ? (
              <div ref={runConfigRef} className="relative">
                <button
                  data-testid="agent-playground-run-config"
                  type="button"
                  onClick={() => setIsRunConfigOpen((isOpen) => !isOpen)}
                  aria-expanded={isRunConfigOpen}
                  aria-haspopup="dialog"
                  aria-controls="agent-playground-run-config-menu"
                  className={WORKSTATION_BUTTON_CLASS}
                >
                  <Settings2 aria-hidden="true" className="text-[var(--entity-600)]" />
                  <span>{selectedRunMode.label}</span>
                  <span className="h-3.5 w-px bg-slate-200" aria-hidden="true" />
                  <span>{selectedModelStrategy.label}</span>
                  <ChevronDown
                    aria-hidden="true"
                    className={`text-slate-400 transition-transform ${
                      isRunConfigOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {isRunConfigOpen ? (
                  <div
                    id="agent-playground-run-config-menu"
                    role="dialog"
                    aria-label="Run configuration"
                    className="absolute right-0 top-[calc(100%+6px)] z-30 w-[min(340px,calc(100vw-2rem))] rounded-[10px] border border-slate-200 bg-white p-3 shadow-[0_12px_32px_-12px_rgba(15,23,42,.28),0_2px_6px_rgba(15,23,42,.06)]"
                  >
                    <div className="space-y-2">
                      <span className="block text-pane-caption font-semibold uppercase tracking-[.04em] text-slate-400">
                        Trace detail
                      </span>
                      <div className="grid grid-cols-3 gap-0.5 rounded-[8px] bg-slate-100 p-0.5">
                        {RUN_MODE_OPTIONS.map((option) => {
                          const isActive = option.id === runMode;

                          return (
                            <button
                              key={option.id}
                              data-testid={`agent-playground-run-mode-${option.id}`}
                              type="button"
                              onClick={() => handleRunModeChange(option.id)}
                              disabled={isSimulating}
                              aria-pressed={isActive}
                              className={`h-7 rounded-[6px] px-2 text-pane-meta font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--entity-500)] disabled:cursor-not-allowed disabled:opacity-45 ${
                                isActive
                                  ? "bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,.12)]"
                                  : "text-slate-500 hover:text-slate-800"
                              }`}
                            >
                              {option.label}
                            </button>
                          );
                        })}
                      </div>
                      <p className="min-h-8 text-pane-meta leading-normal text-slate-500">
                        {selectedRunMode.description}
                      </p>
                    </div>

                    <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                      <span className="block text-pane-caption font-semibold uppercase tracking-[.04em] text-slate-400">
                        Model strategy
                      </span>
                      <div className="grid grid-cols-2 gap-0.5 rounded-[8px] bg-slate-100 p-0.5">
                        {MODEL_STRATEGY_OPTIONS.map((option) => {
                          const isActive = option.id === modelStrategy;

                          return (
                            <button
                              key={option.id}
                              data-testid={`agent-playground-model-strategy-${option.id}`}
                              type="button"
                              onClick={() => handleModelStrategyChange(option.id)}
                              disabled={isSimulating}
                              aria-pressed={isActive}
                              className={`h-7 rounded-[6px] px-2 text-pane-meta font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--entity-500)] disabled:cursor-not-allowed disabled:opacity-45 ${
                                isActive
                                  ? "bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,.12)]"
                                  : "text-slate-500 hover:text-slate-800"
                              }`}
                            >
                              {option.label}
                            </button>
                          );
                        })}
                      </div>
                      <p className="min-h-8 text-pane-meta leading-normal text-slate-500">
                        {selectedModelStrategy.description}
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
            <button
              type="button"
              onClick={handleNewChat}
              disabled={isSimulating}
              className={WORKSTATION_BUTTON_CLASS}
            >
              <MessageSquarePlus aria-hidden="true" />
              New Chat
            </button>
            <button
              type="button"
              data-testid="agent-playground-copy-trace"
              onClick={handleCopyTrace}
              className={WORKSTATION_BUTTON_CLASS}
            >
              {isCopied ? (
                <Check aria-hidden="true" className="text-[var(--entity-600)]" />
              ) : (
                <Copy aria-hidden="true" />
              )}
              {isCopied ? "Copied" : "Copy Trace"}
            </button>
          </>
        }
      />

      {error && (
        <PlaygroundErrorBanner testId="agent-playground-error" onDismiss={() => setError(null)}>
          {error}
        </PlaygroundErrorBanner>
      )}

      <div
        data-testid="agent-playground-history"
        className="app-scrollbar flex-1 space-y-4 overflow-y-auto p-3.5 sm:p-6"
        ref={scrollRef}
      >
        {history.length === 0 && !isSimulating && (
          <PlaygroundEmptyHistory>
            Chat with the system to test its reasoning and routing.
          </PlaygroundEmptyHistory>
        )}

        {history.map((item, i) => {
          if (item.type === "message" && item.content.trim()) {
            const isUser = item.content.startsWith("**User:**");
            const cleanContent = isUser
              ? item.content.replace("**User:**", "").trim()
              : item.content;
            return isUser ? (
              <PlaygroundMessage key={i} role="user">{cleanContent}</PlaygroundMessage>
            ) : (
              <PlaygroundMessage key={i} role="assistant">
                {showRunModeToggle && runMode === "verbose" ? (
                  <span className={PLAYGROUND_TRACE_HEADING_CLASS}>
                    Final response
                  </span>
                ) : null}
                <ReactMarkdown
                  components={markdownComponents}
                  rehypePlugins={[rehypeLinkify]}
                >
                  {cleanContent}
                </ReactMarkdown>
              </PlaygroundMessage>
            );
          } else if (item.type === "internal_draft") {
            return (
              <details
                key={i}
                className="rounded-[10px] border border-amber-200 bg-amber-50 px-3 py-2 text-pane-body sm:ml-10 sm:w-[85%]"
              >
                <summary className="cursor-pointer text-pane-meta font-semibold text-amber-800">
                  Internal draft · Verbose only
                </summary>
                <div className="mt-2.5 border-t border-amber-200 pt-2.5 text-amber-950">
                  <ReactMarkdown components={markdownComponents}>
                    {item.draft}
                  </ReactMarkdown>
                </div>
              </details>
            );
          } else if (item.type === "routing_decision") {
            return (
              <div
                key={i}
                className="flex flex-col gap-1.5 rounded-[10px] border border-sky-200 bg-sky-50 px-3 py-2.5 text-pane-body text-sky-900 sm:ml-10 sm:w-[85%]"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Network aria-hidden="true" className="h-3.5 w-3.5 text-sky-600" />
                  <span className="text-pane-meta font-semibold text-sky-700">
                    Routing decision · {item.phase.replaceAll("_", " ")}
                  </span>
                  {item.modelName ? (
                    <span className="rounded-full border border-sky-200 bg-white px-2 font-mono text-pane-caption leading-5 text-sky-700">
                      {item.modelName}
                    </span>
                  ) : null}
                </div>
                <p className="leading-relaxed text-sky-800">{item.summary}</p>
                {item.reason ? (
                  <p className="font-mono text-pane-meta text-sky-700">
                    Criterion: {item.reason.replaceAll("_", " ")}
                  </p>
                ) : null}
                {item.delegates?.length ? (
                  <ul className="space-y-1 border-t border-sky-200 pt-2">
                    {item.delegates.map((delegate) => (
                      <li key={delegate.name}>
                        <span className="font-semibold">{delegate.name}:</span>{" "}
                        {delegate.capability}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            );
          } else if (item.type === "skill_start") {
            const isSubAgent =
              item.args?.request !== undefined &&
              Object.keys(item.args).length === 1;
            const tone = isSubAgent ? "fuchsia" : "violet";
            return (
              <div
                key={i}
                className="flex w-full flex-col gap-1.5 animate-in fade-in sm:ml-10 sm:w-[85%]"
              >
                <PlaygroundTraceLabel tone={tone} icon={<Loader2 aria-hidden="true" className="animate-spin" />}>
                  <span>
                    {isSubAgent ? "Delegating task:" : "Executing Workflow:"}
                  </span>
                  <PlaygroundTraceChip tone={tone}>{item.skillName}</PlaygroundTraceChip>
                </PlaygroundTraceLabel>
                <PlaygroundTracePanel label={isSubAgent ? "Agent Instructions / Request" : "Parameters"}>
                  {isSubAgent ? (
                    <pre className={PLAYGROUND_TRACE_PRE_CLASS}>
                      {typeof item.args.request === "string"
                        ? item.args.request
                        : JSON.stringify(item.args.request, null, 2)}
                    </pre>
                  ) : (
                    <div className={PLAYGROUND_TRACE_WELL_CLASS}>
                      <RecursiveJsonViewer data={item.args} />
                    </div>
                  )}
                </PlaygroundTracePanel>
              </div>
            );
          } else if (item.type === "skill_node_end") {
            return (
              <PlaygroundNodeCard
                key={i}
                title="Graph Node Completed:"
                node={item.nodeId}
                modelName={item.modelName}
                className="my-2 animate-in fade-in sm:ml-14 sm:w-[80%]"
              >
                <div>
                  <h4 className={PLAYGROUND_TRACE_HEADING_CLASS}>
                    State Updates
                  </h4>
                  <div className={PLAYGROUND_TRACE_WELL_CLASS}>
                    <RecursiveJsonViewer data={item.updates} />
                  </div>
                </div>
              </PlaygroundNodeCard>
            );
          } else if (item.type === "skill_edge_traversal") {
            return (
              <div
                key={i}
                className="my-2 flex w-full flex-col gap-1.5 animate-in fade-in sm:ml-14 sm:w-[80%]"
              >
                <PlaygroundEdgeTraversal source={item.source} target={item.target}
                  condition={item.condition} reasoning={item.reasoning} />
              </div>
            );
          } else if (item.type === "skill_tool_start") {
            return (
              <div
                key={i}
                className="my-2 flex w-full flex-col gap-1.5 border-l-2 border-emerald-200 pl-3 animate-in fade-in sm:ml-16 sm:w-[75%]"
              >
                <PlaygroundTraceLabel tone="emerald" icon={<Loader2 aria-hidden="true" className="animate-spin" />}>
                  <span>Calling Tool / MCP:</span>
                  <PlaygroundTraceChip tone="emerald">{item.toolName}</PlaygroundTraceChip>
                </PlaygroundTraceLabel>
                <PlaygroundTracePanel label="Tool Inputs">
                  <div className={PLAYGROUND_TRACE_WELL_CLASS}>
                    <RecursiveJsonViewer data={item.args} />
                  </div>
                </PlaygroundTracePanel>
              </div>
            );
          } else if (item.type === "skill_tool_end") {
            return (
              <div
                key={i}
                className="mb-4 flex w-full flex-col gap-1.5 border-l-2 border-emerald-200 pl-3 animate-in fade-in sm:ml-16 sm:w-[75%]"
              >
                <PlaygroundTraceLabel tone="emerald" icon={<CheckCircle2 aria-hidden="true" />}>
                  <span>Tool / MCP Completed</span>
                </PlaygroundTraceLabel>
                <PlaygroundTracePanel label="Tool Outputs">
                  <div className={PLAYGROUND_TRACE_WELL_CLASS}>
                    <RecursiveJsonViewer data={item.result} />
                  </div>
                </PlaygroundTracePanel>
              </div>
            );
          } else if (item.type === "skill_end") {
            return (
              <div
                key={i}
                className="mb-4 flex w-full flex-col gap-1.5 animate-in fade-in sm:ml-10 sm:w-[85%]"
              >
                <PlaygroundTraceLabel tone="fuchsia" icon={<CheckCircle2 aria-hidden="true" />}>
                  <span>Execution Completed:</span>
                  <PlaygroundTraceChip tone="fuchsia">{item.skillName}</PlaygroundTraceChip>
                </PlaygroundTraceLabel>
                <PlaygroundTracePanel label="Final Output">
                  {typeof item.result === "string" ? (
                    <pre className={PLAYGROUND_TRACE_PRE_CLASS}>
                      <LinkifiedText text={item.result} />
                    </pre>
                  ) : (
                    <div className={PLAYGROUND_TRACE_WELL_CLASS}>
                      <RecursiveJsonViewer data={item.result} linkifyStrings />
                    </div>
                  )}
                </PlaygroundTracePanel>
              </div>
            );
          } else if (item.type === "final_result") {
            return (
              <div
                key={i}
                className="mb-4 flex w-full flex-col gap-1.5 animate-in fade-in sm:ml-10 sm:w-[85%]"
              >
                <PlaygroundTraceLabel tone="sky" icon={<CheckCircle2 aria-hidden="true" />}>
                  <span>Final Structured Response</span>
                </PlaygroundTraceLabel>
                <PlaygroundTracePanel>
                  <div className={PLAYGROUND_TRACE_WELL_CLASS}>
                    <RecursiveJsonViewer data={item.result} linkifyStrings />
                  </div>
                </PlaygroundTracePanel>
              </div>
            );
          }
          return null;
        })}

        {isSimulating && (
          <PlaygroundProcessing status>
            {activeModel
              ? `Processing with ${activeModel}...`
              : "Processing..."}
          </PlaygroundProcessing>
        )}
      </div>

      <PlaygroundMcpHeaders
        inputs={mcpHeaderInputs}
        values={mcpHeaderValues}
        onChange={setMcpHeaderValue}
        disabled={isSimulating}
        minimized={isMcpHeadersMinimized}
        onMinimizedChange={setIsMcpHeadersMinimized}
      />

      <div className={PLAYGROUND_COMPOSER_BAR_CLASS}>
        <form onSubmit={handleSendMessage} className={PLAYGROUND_COMPOSER_CLASS}>
          <input
            data-testid="agent-playground-input"
            aria-label="Test message"
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              pendingSkillInterrupt
                ? `Reply to resume ${pendingSkillInterrupt.skillName}...`
                : "Type your request..."
            }
            className={PLAYGROUND_COMPOSER_INPUT_CLASS}
            disabled={isSimulating}
          />
          <button
            data-testid="agent-playground-send"
            aria-label="Send test message"
            type="submit"
            disabled={isSimulating || !input.trim()}
            className={PLAYGROUND_SEND_BUTTON_CLASS}
          >
            <Send aria-hidden="true" />
          </button>
        </form>
      </div>
    </div>
  );
};

"use client";

import { releaseConnectionHeaders, releaseHeaderInputs, type ReleaseTestTarget } from "../release-target";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { useId, useState, useRef, useEffect, useMemo } from "react";
import {
  Send,
  User,
  FileTerminal,
  MessageSquare,
  Loader2,
  CheckCircle2,
  Check,
  Copy,
  MessageSquarePlus,
  Play,
} from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import type { ManifestNode, SkillConfig } from "@/src/features/authoring";
import type { Message } from "@/src/features/execution";
import { v4 as uuidv4 } from "uuid";
import { RecursiveJsonViewer } from "@/src/components/shared/json-tools/RecursiveJsonViewer";
import {
  LinkifiedText,
  rehypeLinkify,
} from "@/src/components/shared/LinkifiedText";
import { WORKSTATION_BUTTON_CLASS, WORKSTATION_PRIMARY_BUTTON_CLASS } from "@/src/features/resources/ui";
import {
  buildSkillInput,
  getSkillInputFields,
  getTriggerPayload,
  type SkillInputDraft,
} from "../skill-input-form";
import { SkillInputFields } from "./SkillInputFields";
import {
  buildMcpRuntimeRequestHeaders,
  getSkillMcpHeaderInputs,
} from "./mcp-runtime-headers";
import {
  PLAYGROUND_TRACE_HEADING_CLASS,
  PlaygroundEdgeTraversal,
  PlaygroundMcpHeaders,
  PlaygroundMessage,
  PlaygroundNodeCard,
  PlaygroundProcessing,
  PlaygroundTraceChip,
  PlaygroundTraceLabel,
  PlaygroundTracePanel,
  PLAYGROUND_COMPOSER_BAR_CLASS,
  PLAYGROUND_COMPOSER_CLASS,
  PLAYGROUND_COMPOSER_INPUT_CLASS,
  PLAYGROUND_SEND_BUTTON_CLASS,
  PlaygroundEmptyHistory,
  PlaygroundErrorBanner,
  PlaygroundHeader,
  playgroundTabId,
  type PlaygroundTab,
} from "./PlaygroundChrome";
import { usePersistedMcpRuntimeHeaderValues } from "./use-persisted-mcp-runtime-header-values";

type MarkdownCodeProps = ComponentPropsWithoutRef<"code"> & {
  inline?: boolean;
};

const getErrorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const ATTEMPTED_MAPPINGS_MARKER = "Attempted mappings:";
const INFERENCE_ERROR_MARKER = ". Inference error:";

type AttemptedMappingsError = {
  summary: string;
  attemptedMappings: string;
  inferenceError?: string;
};

function parseAttemptedMappingsError(
  message: string
): AttemptedMappingsError | null {
  const attemptedMappingsIndex = message.indexOf(ATTEMPTED_MAPPINGS_MARKER);
  if (attemptedMappingsIndex === -1) return null;

  const summary = message.slice(0, attemptedMappingsIndex).trim();
  const diagnosticStart =
    attemptedMappingsIndex + ATTEMPTED_MAPPINGS_MARKER.length;
  const diagnosticAndInference = message.slice(diagnosticStart).trim();
  const inferenceIndex = diagnosticAndInference.lastIndexOf(
    INFERENCE_ERROR_MARKER
  );
  const rawDiagnostic =
    inferenceIndex === -1
      ? diagnosticAndInference
      : diagnosticAndInference.slice(0, inferenceIndex).trim();
  const diagnostic = rawDiagnostic.endsWith(".")
    ? rawDiagnostic.slice(0, -1)
    : rawDiagnostic;

  let attemptedMappings = diagnostic;
  try {
    attemptedMappings = JSON.stringify(JSON.parse(diagnostic), null, 2);
  } catch {
    // Truncated diagnostics are intentionally not valid JSON. Preserve them.
  }

  const inferenceError =
    inferenceIndex === -1
      ? undefined
      : diagnosticAndInference
          .slice(inferenceIndex + INFERENCE_ERROR_MARKER.length)
          .trim();

  return {
    summary,
    attemptedMappings,
    inferenceError,
  };
}

function PlaygroundErrorMessage({ message }: { message: string }) {
  const parsed = parseAttemptedMappingsError(message);
  if (!parsed) return <>{message}</>;

  return (
    <div className="min-w-0 space-y-2">
      {parsed.summary ? <p>{parsed.summary}</p> : null}
      <pre
        data-testid="skill-playground-error-attempted-mappings"
        className="app-scrollbar max-h-64 w-full overflow-auto rounded-[7px] border border-red-200 bg-white p-2.5 font-mono text-pane-caption leading-relaxed text-red-900"
      >
        <code>
          {ATTEMPTED_MAPPINGS_MARKER}
          {"\n"}
          {parsed.attemptedMappings}
        </code>
      </pre>
      {parsed.inferenceError ? (
        <p>
          <span className="font-semibold">Inference error:</span>{" "}
          {parsed.inferenceError}
        </p>
      ) : null}
    </div>
  );
}

async function getResponseErrorMessage(response: Response): Promise<string> {
  const contentType = response.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    const payload = (await response.json().catch(() => null)) as
      | { error?: string | { message?: string } }
      | null;

    if (typeof payload?.error === "string") return payload.error;
    if (payload?.error && typeof payload.error === "object" && payload.error.message) return payload.error.message;
  }

  const text = await response.text().catch(() => "");
  if (text.trim()) {
    return text.trim();
  }

  return `Request failed with HTTP ${response.status}.`;
}

const getNodeLabel = (nodes: ManifestNode[] | undefined, nodeId: string) =>
  nodes?.find((node) => node.id === nodeId)?.data.label || nodeId;

const MarkdownComponents: Components = {
  a: ({ children, href }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
  code({ children, className, ...rest }: MarkdownCodeProps) {
    const match = /language-(\w+)/.exec(className || "");

    if (match && match[1] === "json") {
      try {
        const data = JSON.parse(String(children).replace(/\n$/, ""));
        if (data && typeof data === "object" && "extracted_data" in data) {
          const { extracted_data } = data as {
            extracted_data: unknown;
          };
          return (
            <div className="not-prose my-3 w-full overflow-hidden rounded-[10px] border border-sky-200 bg-sky-50/60 font-sans">
              <div className="flex items-center gap-2 border-b border-sky-200 bg-sky-50 px-3 py-2">
                <User aria-hidden="true" className="h-3.5 w-3.5 text-sky-700" />
                <h3 className="m-0 text-pane-body font-semibold text-sky-900">
                  Final Output
                </h3>
              </div>
              <div className="app-scrollbar max-h-96 overflow-auto bg-white p-3">
                <RecursiveJsonViewer data={extracted_data} linkifyStrings />
              </div>
            </div>
          );
        }
        return (
          <div className="not-prose my-3 w-full overflow-hidden rounded-[10px] border border-slate-200 bg-white font-sans">
            <div className="app-scrollbar max-h-96 overflow-auto p-3">
              <RecursiveJsonViewer data={data} linkifyStrings />
            </div>
          </div>
        );
      } catch {}
    }
    return (
      <code className={className} {...rest}>
        {typeof children === "string" ? (
          <LinkifiedText text={children} />
        ) : (
          children
        )}
      </code>
    );
  },
};

type HistoryEvent =
  | {
      type: "node_end";
      node: string;
      updates: Record<string, unknown>;
      fullState?: Record<string, unknown>;
      modelName?: string;
    }
  | {
      type: "edge_traversal";
      source: string;
      target: string;
      condition?: string;
      reasoning?: string;
    }
  | { type: "tool_start"; toolName: string; args: Record<string, unknown> }
  | { type: "tool_end"; toolName: string; result: unknown };

type SkillPlaygroundTab = "chat" | "state";

const SKILL_PLAYGROUND_TABS: Array<PlaygroundTab<SkillPlaygroundTab>> = [
  { id: "chat", label: "Chat", icon: <MessageSquare />, testId: "skill-playground-tab-chat" },
  { id: "state", label: "State Inspector", icon: <FileTerminal />, testId: "skill-playground-tab-state" },
];

interface SkillPlaygroundProps {
  isOpen: boolean;
  config: SkillConfig;
  messages: Message[];
  setMessages: React.Dispatch<React.SetStateAction<Message[]>>;
  onClose: () => void;
  onActiveNodeChange?: (nodeId: string | null) => void;
  returnLabel?: string;
  headerLeading?: ReactNode;
  releaseTarget?: ReleaseTestTarget;
}

export const SkillPlayground = ({
  isOpen,
  config,
  messages,
  setMessages,
  onClose,
  onActiveNodeChange,
  returnLabel = "Return to editor",
  headerLeading,
  releaseTarget,
}: SkillPlaygroundProps) => {
  const [input, setInput] = useState("");
  const [inputDraft, setInputDraft] = useState<SkillInputDraft>({});
  const [inputErrors, setInputErrors] = useState<Record<string, string>>({});
  const triggerPayload = useMemo(() => getTriggerPayload(config.orchestration?.nodes), [config]);
  const inputFields = useMemo(() => getSkillInputFields(triggerPayload), [triggerPayload]);
  const [isSimulating, setIsSimulating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<SkillPlaygroundTab>("chat");
  const panelId = useId();
  const [stateHistory, setStateHistory] = useState<HistoryEvent[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputFormRef = useRef<HTMLFormElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  useEffect(() => () => requestRef.current?.abort(), []);

  const focusComposer = () => {
    if (inputRef.current) inputRef.current.focus();
    else inputFormRef.current?.querySelector<HTMLElement>("input, textarea, button[type=submit]")?.focus();
  };

  useEffect(() => {
    if (isOpen) focusComposer();
  }, [isOpen]);

  const [threadId, setThreadId] = useState(() => uuidv4());
  const [pendingReleaseResume, setPendingReleaseResume] = useState<{ runId: string; interruptId: string } | null>(null);
  const [interruptedNode, setInterruptedNode] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  useEffect(() => {
    if (interruptedNode) inputRef.current?.focus();
  }, [interruptedNode]);

  const [activeModel, setActiveModel] = useState<string | null>(null);
  const mcpHeaderInputs = useMemo(() => releaseTarget ? releaseHeaderInputs(releaseTarget) : getSkillMcpHeaderInputs(config), [config, releaseTarget]);
  const {
    values: mcpHeaderValues,
    setValue: setMcpHeaderValue,
  } = usePersistedMcpRuntimeHeaderValues("skill", config.id, mcpHeaderInputs);
  const [isMcpHeadersMinimized, setIsMcpHeadersMinimized] = useState(false);

  const handleNewChat = () => {
    setMessages([]);
    setStateHistory([]);
    setError(null);
    setActiveModel(null);
    setInterruptedNode(null);
    setPendingReleaseResume(null);
    setIsCopied(false);
    setInput("");
    setInputErrors({});
    setActiveTab("chat");
    setThreadId(uuidv4());
    onActiveNodeChange?.(null);
    focusComposer();
  };

  const handleCopyTrace = async () => {
    let trace = "## Skill Execution Trace\n\n";

    messages.forEach((m) => {
      trace += `**${m.role === "user" ? "User" : "Assistant"}:**\n${m.content}\n\n`;
    });

    if (stateHistory.length > 0) {
      trace += "### State History\n\n";
      stateHistory.forEach((h) => {
        if (h.type === "node_end") {
          trace += `**Graph Node Completed:** ${h.node}\n`;
          trace += `State Updates:\n\`\`\`json\n${JSON.stringify(h.updates, null, 2)}\n\`\`\`\n\n`;
        } else if (h.type === "edge_traversal") {
          trace += `**Traversing Edge:** ${h.source} -> ${h.target}\n`;
          if (h.condition) trace += `Condition: "${h.condition}"\n`;
          if (h.reasoning) trace += `Reasoning: ${h.reasoning}\n`;
          trace += `\n`;
        } else if (h.type === "tool_start") {
          trace += `**Calling Tool:** ${h.toolName}\n`;
          trace += `Arguments:\n\`\`\`json\n${JSON.stringify(h.args, null, 2)}\n\`\`\`\n\n`;
        } else if (h.type === "tool_end") {
          trace += `**Tool Completed:** ${h.toolName}\n`;
          trace += `Result:\n\`\`\`json\n${JSON.stringify(h.result, null, 2)}\n\`\`\`\n\n`;
        }
      });
    }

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
  }, [messages, stateHistory]);

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSimulating) return;

    // A paused run takes a text reply; a new run takes structured trigger input.
    let resumeValue: string | undefined;
    let skillInput: Record<string, unknown> | undefined;
    if (interruptedNode) {
      if (!input.trim()) return;
      resumeValue = input.trim();
    } else {
      const built = buildSkillInput(triggerPayload, inputDraft);
      if (!built.ok) {
        setInputErrors(built.errors);
        const firstInvalid = inputFields.findIndex(field => built.errors[field.name]);
        inputFormRef.current?.querySelectorAll<HTMLElement>("input, textarea")[firstInvalid]?.focus();
        return;
      }
      setInputErrors({});
      skillInput = built.value;
    }

    const requestThreadId = resumeValue ? threadId : uuidv4();
    if (!resumeValue) {
      setThreadId(requestThreadId);
    }

    const controller = new AbortController();
    requestRef.current = controller;

    setError(null);

    const displayContent = resumeValue ?? JSON.stringify(skillInput, null, 2);
    setMessages((prev) => [...prev, { role: "user", content: displayContent }]);

    setStateHistory([]);
    setInput("");

    setIsSimulating(true);
    setActiveTab("state");
    setInterruptedNode(null);

    let receivedExecutionStream = false;
    try {
      const body = releaseTarget ? {
        threadId: requestThreadId,
        mcpHeaders: releaseConnectionHeaders(releaseTarget, mcpHeaderValues),
        ...(resumeValue && pendingReleaseResume ? { resume: { ...pendingReleaseResume, data: resumeValue } } : { input: skillInput }),
      } : {
        config,
        ...(resumeValue ? {} : { input: skillInput }),
        thread_id: requestThreadId,
        resume_value: resumeValue,
      };

      const response = await fetch(releaseTarget?.endpoint ?? "/api/skills/simulate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(releaseTarget ? {} : buildMcpRuntimeRequestHeaders(mcpHeaderValues)),
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("text/event-stream")) {
        throw new Error(await getResponseErrorMessage(response));
      }
      receivedExecutionStream = true;

      const reader = response.body?.getReader();
      if (!reader) throw new Error("No readable stream available");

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

            if (event.type === "node_start") {
              onActiveNodeChange?.(event.node);
              setActiveModel(event.modelName || null);
            } else if (event.type === "node_end") {
              setActiveModel(null);
              const nodeName = getNodeLabel(
                config.orchestration?.nodes,
                event.node
              );
              setStateHistory((prev) => [
                ...prev,
                {
                  type: "node_end",
                  node: nodeName,
                  updates: event.stateUpdates,
                  fullState: event.fullState,
                  modelName: event.modelName,
                },
              ]);
            } else if (event.type === "edge_traversal") {
              const sourceName = getNodeLabel(
                config.orchestration?.nodes,
                event.source
              );
              const targetName = getNodeLabel(
                config.orchestration?.nodes,
                event.target
              );
              setStateHistory((prev) => [
                ...prev,
                {
                  type: "edge_traversal",
                  source: sourceName,
                  target: targetName,
                  condition: event.condition,
                  reasoning: event.reasoning,
                },
              ]);
            } else if (event.type === "tool_start") {
              setStateHistory((prev) => [
                ...prev,
                {
                  type: "tool_start",
                  toolName: event.toolName,
                  args: event.args,
                },
              ]);
            } else if (event.type === "tool_end") {
              setStateHistory((prev) => [
                ...prev,
                {
                  type: "tool_end",
                  toolName: event.toolName,
                  result: event.result,
                },
              ]);
            } else if (event.type === "interrupt") {
              receivedResult = true;
              if (releaseTarget) setPendingReleaseResume({ runId: event.runId, interruptId: event.interruptId });
              const nodeName =
                typeof event.nodeLabel === "string" && event.nodeLabel.trim()
                  ? event.nodeLabel
                  : getNodeLabel(config.orchestration?.nodes, event.node);
              const feedbackRequest =
                typeof event.feedbackRequest === "string"
                  ? event.feedbackRequest.trim()
                  : "";
              setActiveModel(null);
              setInterruptedNode(event.node);
              onActiveNodeChange?.(event.node);
              setMessages((prev) => [
                ...prev,
                {
                  role: "assistant",
                  content: feedbackRequest
                    ? `⏸️ **Waiting for Human Input at node:** \`${nodeName}\`.\n\n${feedbackRequest}`
                    : `⏸️ **Waiting for Human Input at node:** \`${nodeName}\`.\n\nPlease provide the requested feedback to continue.`,
                },
              ]);
              setActiveTab("chat");
            } else if (event.type === "final") {
              receivedResult = true;
              setPendingReleaseResume(null);
              setActiveModel(null);
              onActiveNodeChange?.(null);
              const formattedJson = JSON.stringify(event.result, null, 2);
              setMessages((prev) => [
                ...prev,
                {
                  role: "assistant",
                  content: `\`\`\`json\n${formattedJson}\n\`\`\``,
                },
              ]);
              setActiveTab("chat");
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
      // A released run consumes its pending interrupt before opening the stream.
      if (releaseTarget && receivedExecutionStream) {
        setPendingReleaseResume(null);
        setInterruptedNode(null);
        setThreadId(uuidv4());
      } else if (releaseTarget && resumeValue) {
        setInterruptedNode(interruptedNode);
      }
      setActiveModel(null);
      setError(getErrorMessage(err));
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: "❌ Execution failed." },
      ]);
      onActiveNodeChange?.(null);
    } finally {
      if (!controller.signal.aborted) {
        setIsSimulating(false);
        if (!interruptedNode) onActiveNodeChange?.(null);
      }
      if (requestRef.current === controller) requestRef.current = null;
    }
  };

  return (
    <div
      data-testid="skill-playground-panel"
      className="relative flex h-full min-w-0 flex-col bg-slate-50/60"
    >
      <h2 className="sr-only">Skill Playground</h2>
      <PlaygroundHeader
        backLabel={returnLabel}
        backTestId="skill-playground-close"
        onBack={onClose}
        leading={headerLeading}
        tabs={{ label: "Playground views", items: SKILL_PLAYGROUND_TABS, active: activeTab, onChange: setActiveTab, panelId }}
        actions={
          <>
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
              data-testid="skill-playground-copy-trace"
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
        <PlaygroundErrorBanner testId="skill-playground-error" onDismiss={() => setError(null)}>
          <PlaygroundErrorMessage message={error} />
        </PlaygroundErrorBanner>
      )}

      <div
        data-testid={
          activeTab === "chat"
            ? "skill-playground-chat-panel"
            : "skill-playground-state-panel"
        }
        id={panelId}
        role="tabpanel"
        aria-labelledby={playgroundTabId(panelId, activeTab)}
        className="app-scrollbar flex-1 space-y-4 overflow-y-auto p-3.5 sm:p-6"
        ref={scrollRef}
      >
        {activeTab === "chat" ? (
          <div className="space-y-4">
            {messages.length === 0 && !isSimulating ? (
              <PlaygroundEmptyHistory>
                Run the skill and inspect chat output or execution state.
              </PlaygroundEmptyHistory>
            ) : null}
            {messages.map((msg, i) =>
              msg.role === "user" ? (
                <PlaygroundMessage key={i} role="user">{msg.content}</PlaygroundMessage>
              ) : (
                <PlaygroundMessage key={i} role="assistant">
                  <div className="prose prose-sm prose-slate max-w-none text-pane-body prose-p:leading-relaxed prose-a:text-[var(--entity-700)] prose-code:font-mono prose-pre:rounded-[7px]">
                    <ReactMarkdown
                      components={MarkdownComponents}
                      rehypePlugins={[rehypeLinkify]}
                    >
                      {msg.content}
                    </ReactMarkdown>
                  </div>
                </PlaygroundMessage>
              )
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {stateHistory.length === 0 && !isSimulating && (
              <PlaygroundEmptyHistory>
                Run an execution to see state updates.
              </PlaygroundEmptyHistory>
            )}
            {stateHistory.map((history, i) => {
              if (history.type === "node_end") {
                return (
                  <PlaygroundNodeCard
                    key={i}
                    title="Node Completed:"
                    node={history.node}
                    modelName={history.modelName}
                    className="animate-in fade-in slide-in-from-bottom-2"
                  >
                    <div>
                      <h4 className={PLAYGROUND_TRACE_HEADING_CLASS}>
                        State Updates
                      </h4>
                      <RecursiveJsonViewer data={history.updates} />
                    </div>
                    {history.fullState && (
                      <div className="border-t border-slate-100 pt-3">
                        <h4 className={PLAYGROUND_TRACE_HEADING_CLASS}>
                          Global State
                        </h4>
                        <RecursiveJsonViewer data={history.fullState} />
                      </div>
                    )}
                  </PlaygroundNodeCard>
                );
              } else if (history.type === "tool_start") {
                return (
                  <div
                    key={i}
                    className="my-2 flex flex-col gap-1.5 animate-in fade-in sm:ml-6"
                  >
                    <PlaygroundTraceLabel tone="teal" icon={<Loader2 aria-hidden="true" className="animate-spin" />} className="px-1">
                      <span>Executing Tool:</span>
                      <PlaygroundTraceChip tone="teal">{history.toolName}</PlaygroundTraceChip>
                    </PlaygroundTraceLabel>
                    <PlaygroundTracePanel label="Arguments" className="app-scrollbar max-h-96 overflow-y-auto sm:ml-10">
                      <RecursiveJsonViewer data={history.args} />
                    </PlaygroundTracePanel>
                  </div>
                );
              } else if (history.type === "tool_end") {
                return (
                  <div
                    key={i}
                    className="my-2 flex flex-col gap-1.5 animate-in fade-in sm:ml-6"
                  >
                    <PlaygroundTraceLabel tone="fuchsia" icon={<CheckCircle2 aria-hidden="true" />} className="px-1">
                      <span>Tool Completed:</span>
                      <PlaygroundTraceChip tone="fuchsia">{history.toolName}</PlaygroundTraceChip>
                    </PlaygroundTraceLabel>
                    <PlaygroundTracePanel label="Result" className="app-scrollbar max-h-96 overflow-y-auto sm:ml-10">
                      <RecursiveJsonViewer data={history.result} />
                    </PlaygroundTracePanel>
                  </div>
                );
              } else {
                return (
                  <div
                    key={i}
                    className="my-2 flex flex-col gap-1.5 animate-in fade-in sm:ml-6"
                  >
                    <PlaygroundEdgeTraversal source={history.source} target={history.target}
                      condition={history.condition} reasoning={history.reasoning} />
                  </div>
                );
              }
            })}
          </div>
        )}

        {isSimulating && (
          <PlaygroundProcessing>
            {activeModel
              ? `Processing with ${activeModel}...`
              : "Agent Processing..."}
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
        {interruptedNode ? (
          <form onSubmit={handleSendMessage} className={PLAYGROUND_COMPOSER_CLASS}>
            <input
              data-testid="skill-playground-input"
              aria-label="Reply to continue the run"
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Type your feedback, or instructions..."
              className={PLAYGROUND_COMPOSER_INPUT_CLASS}
              disabled={isSimulating}
            />
            <button
              data-testid="skill-playground-send"
              aria-label="Send reply"
              type="submit"
              disabled={isSimulating || !input.trim()}
              className={PLAYGROUND_SEND_BUTTON_CLASS}
            >
              <Send aria-hidden="true" />
            </button>
          </form>
        ) : (
          <form ref={inputFormRef} aria-label="Skill input" noValidate onSubmit={handleSendMessage}>
            <div className="app-scrollbar grid max-h-[40vh] gap-3 overflow-y-auto pb-2.5">
              <SkillInputFields
                idPrefix={`${panelId}-input`}
                fields={inputFields}
                draft={inputDraft}
                errors={inputErrors}
                disabled={isSimulating}
                onChange={(name, value) => {
                  setInputDraft((previous) => ({ ...previous, [name]: value }));
                  setInputErrors((previous) => {
                    const next = { ...previous };
                    delete next[name];
                    return next;
                  });
                }}
              />
            </div>
            <div className="flex justify-end">
              <button
                data-testid="skill-playground-send"
                type="submit"
                disabled={isSimulating}
                className={WORKSTATION_PRIMARY_BUTTON_CLASS}
              >
                {isSimulating ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Play aria-hidden="true" />}
                Run Skill
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

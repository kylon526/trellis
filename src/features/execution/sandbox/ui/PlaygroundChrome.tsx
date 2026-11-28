"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { AlertCircle, ArrowLeft, ArrowRight, Bot, Brain, CornerDownRight, GitBranch, Loader2, Minus, Network, Server, X } from "lucide-react";
import {
  WORKSTATION_BUTTON_CLASS, WORKSTATION_GHOST_BUTTON_CLASS, WORKSTATION_GHOST_SMALL_BUTTON_CLASS,
} from "@/src/features/resources/ui";
import type { RuntimeMcpHeaderInput, RuntimeMcpHeaderValues } from "./mcp-runtime-headers";

// Workstation chrome for the Playground sessions: a compact header with a back
// button, the test target controls, optional view tabs and conversation actions,
// over a chat history and a composer.

export type PlaygroundTab<Tab extends string> = { id: Tab; label: string; icon: ReactNode; testId: string };

export const playgroundTabId = (panelId: string, tab: string) => `${panelId}-tab-${tab}`;

export function PlaygroundHeader<Tab extends string>({ backLabel, backTestId, onBack, leading, tabs, actions }: {
  backLabel: string; backTestId?: string; onBack: () => void; leading: ReactNode;
  tabs?: { label: string; items: Array<PlaygroundTab<Tab>>; active: Tab; onChange: (tab: Tab) => void; panelId: string };
  actions?: ReactNode;
}) {
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, current: Tab) => {
    if (!tabs) return;
    const index = tabs.items.findIndex(item => item.id === current);
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.items.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.items.length) % tabs.items.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.items.length - 1;
    if (next === null) return;
    event.preventDefault();
    tabs.onChange(tabs.items[next].id);
    document.getElementById(playgroundTabId(tabs.panelId, tabs.items[next].id))?.focus();
  };

  return <header className="relative flex min-h-[50px] shrink-0 items-stretch gap-x-3.5 border-b border-slate-200 bg-white pl-3.5 pr-2.5 max-lg:flex-wrap max-lg:pl-3">
    <div className="flex min-w-0 flex-[0_1_auto] flex-wrap items-center gap-x-2 gap-y-1.5 py-2 max-lg:flex-1">
      <button type="button" data-testid={backTestId} aria-label={backLabel} title={backLabel} onClick={onBack}
        className={`${WORKSTATION_GHOST_BUTTON_CLASS} -ml-1.5 w-[30px] px-0`}>
        <ArrowLeft aria-hidden="true" />
      </button>
      {leading}
    </div>
    {tabs && <>
      <span aria-hidden="true" className="my-[13px] w-px shrink-0 bg-slate-200 max-lg:hidden" />
      <div role="tablist" aria-label={tabs.label} className="flex gap-0.5 self-stretch max-lg:order-3 max-lg:-mx-1 max-lg:h-[38px] max-lg:basis-full max-lg:border-t max-lg:border-slate-100">
        {tabs.items.map(item => {
          const selected = tabs.active === item.id;
          return <button key={item.id} type="button" role="tab" data-testid={item.testId}
            id={playgroundTabId(tabs.panelId, item.id)} aria-controls={tabs.panelId} aria-selected={selected} tabIndex={selected ? 0 : -1}
            onClick={() => tabs.onChange(item.id)} onKeyDown={event => onTabKeyDown(event, item.id)}
            className={`relative isolate inline-flex items-center gap-1.5 whitespace-nowrap rounded-t-md px-[9px] text-pane-body outline-none before:absolute before:inset-x-px before:inset-y-2.5 before:-z-10 before:rounded-md hover:text-slate-900 hover:before:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[var(--entity-500)] [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0 ${selected
              ? "font-semibold text-slate-900 after:absolute after:inset-x-1.5 after:-bottom-px after:h-0.5 after:rounded-t-sm after:bg-[var(--entity-600)]"
              : "font-medium text-slate-500"}`}>
            <span aria-hidden="true" className="inline-flex">{item.icon}</span>{item.label}
          </button>;
        })}
      </div>
    </>}
    {actions && <div className="ml-auto flex shrink-0 flex-wrap items-center gap-1.5 py-2">{actions}</div>}
  </header>;
}

/** Execution failure shown between the header and the history. */
export function PlaygroundErrorBanner({ testId, onDismiss, children }: { testId: string; onDismiss: () => void; children: ReactNode }) {
  return <div data-testid={testId} role="alert"
    className="mx-3.5 mt-3 flex shrink-0 items-start gap-2.5 rounded-[10px] border border-red-200 bg-red-50 py-2.5 pl-3 pr-1.5 text-pane-meta text-red-800 max-sm:mx-3">
    <AlertCircle aria-hidden="true" className="mt-px h-4 w-4 shrink-0 text-red-600" />
    <div className="min-w-0 flex-1 overflow-auto">{children}</div>
    <button type="button" aria-label="Dismiss execution error" onClick={onDismiss}
      className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-red-700 transition-colors hover:bg-red-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-500">
      <X aria-hidden="true" className="h-3.5 w-3.5" />
    </button>
  </div>;
}

export function PlaygroundEmptyHistory({ children }: { children: ReactNode }) {
  return <p className="py-12 text-center text-pane-meta text-slate-400">{children}</p>;
}

/** Bordered composer row holding a borderless input and the send button. */
export const PLAYGROUND_COMPOSER_CLASS = "flex items-center gap-2 rounded-[10px] border border-slate-300 bg-white p-1 pl-3 shadow-[0_1px_2px_rgba(15,23,42,.04)] transition-[border-color,box-shadow] focus-within:border-slate-500 focus-within:ring-3 focus-within:ring-slate-200 has-[:disabled]:bg-slate-50";
export const PLAYGROUND_COMPOSER_INPUT_CLASS = "h-[34px] min-w-0 flex-1 bg-transparent text-pane-body text-slate-900 outline-none placeholder:text-slate-400 disabled:cursor-not-allowed";
export const PLAYGROUND_SEND_BUTTON_CLASS = "grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[7px] bg-[var(--entity-600)] text-white transition-colors hover:bg-[var(--entity-700)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)] disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-[var(--entity-600)] [&_svg]:h-4 [&_svg]:w-4";
// 1px border + 10px padding around the 44px composer matches the sidebar account footer's 65px.
export const PLAYGROUND_COMPOSER_BAR_CLASS = "shrink-0 border-t border-slate-200 bg-white px-3.5 py-2.5 max-sm:px-3";

// Chat history: messages in the Playground accent, and execution trace events
// as compact mono labels over bordered JSON panels.

const CARD_SHADOW = "shadow-[0_1px_2px_rgba(15,23,42,.04)]";
const FLOATING_SHADOW = "shadow-[0_12px_32px_-12px_rgba(15,23,42,.28),0_2px_6px_rgba(15,23,42,.06)]";

/** One chat turn: user messages right-aligned in the accent color, replies beside an assistant avatar. */
export function PlaygroundMessage({ role, children }: { role: "user" | "assistant"; children: ReactNode }) {
  if (role === "user") {
    return <div className="flex w-full justify-end">
      <div className="max-w-full rounded-[10px] bg-[var(--entity-700)] px-3.5 py-2.5 text-pane-body text-white sm:max-w-[85%]">
        <p className="m-0 whitespace-pre-wrap leading-relaxed">{children}</p>
      </div>
    </div>;
  }
  return <div className="flex w-full justify-start gap-3">
    <span aria-hidden="true" className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[7px] border border-[var(--entity-100)] bg-[var(--entity-50)] text-[var(--entity-600)] [&_svg]:h-[15px] [&_svg]:w-[15px]">
      <Bot />
    </span>
    <div className={`w-full min-w-0 rounded-[10px] border border-slate-200 bg-white px-3.5 py-2.5 text-pane-body text-slate-700 ${CARD_SHADOW} sm:max-w-[85%]`}>
      {children}
    </div>
  </div>;
}

const TRACE_TONES = {
  slate: { text: "text-slate-500", chip: "border-slate-200 bg-slate-100 text-slate-700" },
  violet: { text: "text-violet-700", chip: "border-violet-200 bg-violet-50" },
  fuchsia: { text: "text-fuchsia-700", chip: "border-fuchsia-200 bg-fuchsia-50" },
  emerald: { text: "text-emerald-700", chip: "border-emerald-200 bg-emerald-50" },
  teal: { text: "text-teal-700", chip: "border-teal-200 bg-teal-50" },
  sky: { text: "text-sky-700", chip: "border-sky-200 bg-sky-50" },
  orange: { text: "text-orange-700", chip: "border-orange-200 bg-orange-50" },
} as const;

export type PlaygroundTraceTone = keyof typeof TRACE_TONES;

/** Mono status line for a trace event, e.g. "Calling Tool / MCP: search". */
export function PlaygroundTraceLabel({ tone, icon, className = "", children }: {
  tone: PlaygroundTraceTone; icon: ReactNode; className?: string; children: ReactNode;
}) {
  return <div className={`flex flex-wrap items-center gap-1.5 font-mono text-pane-meta ${TRACE_TONES[tone].text} [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0 ${className}`}>
    {icon}{children}
  </div>;
}

export function PlaygroundTraceChip({ tone, children }: { tone: PlaygroundTraceTone; children: ReactNode }) {
  return <span className={`rounded-[5px] border px-1.5 py-px font-semibold ${TRACE_TONES[tone].chip}`}>{children}</span>;
}

/** Model name beside a trace heading. */
export function PlaygroundModelChip({ children }: { children: ReactNode }) {
  return <span className="shrink-0 rounded-full border border-violet-200 bg-violet-50 px-2 font-mono text-pane-caption leading-5 text-violet-700">{children}</span>;
}

export const PLAYGROUND_TRACE_HEADING_CLASS = "mb-1.5 block text-pane-caption font-semibold uppercase tracking-[.04em] text-slate-400";
/** Inset well holding JSON or preformatted text inside a trace panel. */
export const PLAYGROUND_TRACE_WELL_CLASS = "app-scrollbar max-h-96 overflow-auto rounded-[7px] border border-slate-100 bg-slate-50 p-2";
export const PLAYGROUND_TRACE_PRE_CLASS = `${PLAYGROUND_TRACE_WELL_CLASS} m-0 whitespace-pre-wrap font-mono text-pane-meta leading-relaxed text-slate-700`;

/** Bordered panel under a trace label, with a caption heading. */
export function PlaygroundTracePanel({ label, className = "", children }: { label?: ReactNode; className?: string; children: ReactNode }) {
  return <div className={`min-w-0 rounded-[10px] border border-slate-200 bg-white px-3 py-2.5 text-pane-body text-slate-600 ${CARD_SHADOW} ${className}`}>
    {label && <span className={PLAYGROUND_TRACE_HEADING_CLASS}>{label}</span>}
    {children}
  </div>;
}

/** A completed graph node: title row with the node name and model, over its state updates. */
export function PlaygroundNodeCard({ title, node, modelName, className = "", children }: {
  title: string; node: ReactNode; modelName?: string; className?: string; children: ReactNode;
}) {
  return <div className={`min-w-0 overflow-hidden rounded-[10px] border border-slate-200 bg-white ${CARD_SHADOW} ${className}`}>
    <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <Network aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        <h3 className="m-0 min-w-0 text-pane-body font-semibold text-slate-700">
          {title}{" "}<span className="font-mono text-pane-meta text-violet-700">{node}</span>
        </h3>
      </div>
      {modelName && <PlaygroundModelChip>{modelName}</PlaygroundModelChip>}
    </div>
    <div className="app-scrollbar grid max-h-96 gap-3 overflow-auto p-3">{children}</div>
  </div>;
}

/** Edge between two graph nodes, with the branch condition and router reasoning when present. */
export function PlaygroundEdgeTraversal({ source, target, condition, reasoning }: {
  source: ReactNode; target: ReactNode; condition?: string; reasoning?: string;
}) {
  return <>
    <PlaygroundTraceLabel tone="slate" icon={<CornerDownRight />} className="px-1">
      <span>Traversing edge:</span>
      <PlaygroundTraceChip tone="slate">{source}</PlaygroundTraceChip>
      <ArrowRight aria-hidden="true" className="text-slate-300" />
      <PlaygroundTraceChip tone="slate">{target}</PlaygroundTraceChip>
    </PlaygroundTraceLabel>
    {condition && <PlaygroundTraceLabel tone="orange" icon={<GitBranch />} className="px-1 sm:ml-6">
      <span className={`rounded-[5px] border px-1.5 py-px italic ${TRACE_TONES.orange.chip}`}>Condition met: &quot;{condition}&quot;</span>
    </PlaygroundTraceLabel>}
    {reasoning && <div className="mt-1 flex items-start gap-1.5 px-1 text-pane-body text-slate-600 sm:ml-6">
      <Brain aria-hidden="true" className="mt-1 h-3.5 w-3.5 shrink-0 text-[var(--entity-500)]" />
      <div className={`min-w-0 rounded-[10px] border border-slate-200 bg-white px-3 py-2 leading-relaxed ${CARD_SHADOW}`}>
        <span className="mr-1 font-semibold text-[var(--entity-700)]">Router Logic:</span>
        {reasoning}
      </div>
    </div>}
  </>;
}

/** Running indicator under the history while a request is in flight. */
export function PlaygroundProcessing({ children, status = false }: { children: ReactNode; status?: boolean }) {
  return <div role={status ? "status" : undefined} className="mt-4 flex animate-pulse items-center gap-2 text-pane-meta font-semibold text-[var(--entity-600)] sm:pl-10">
    <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
    <span>{children}</span>
  </div>;
}

/** Floating panel for caller-supplied MCP header values, collapsible to a pill. */
export function PlaygroundMcpHeaders({ inputs, values, onChange, disabled, minimized, onMinimizedChange }: {
  inputs: RuntimeMcpHeaderInput[]; values: RuntimeMcpHeaderValues; onChange: (key: string, value: string) => void;
  disabled: boolean; minimized: boolean; onMinimizedChange: (minimized: boolean) => void;
}) {
  if (!inputs.length) return null;
  return <div className="pointer-events-none absolute bottom-28 right-4 z-20 flex max-w-[calc(100%-2rem)] justify-end">
    {minimized ? (
      <button type="button" onClick={() => onMinimizedChange(false)}
        className={`${WORKSTATION_BUTTON_CLASS} pointer-events-auto animate-in ${FLOATING_SHADOW} duration-200 fade-in slide-in-from-bottom-2 zoom-in-95`}>
        <Server aria-hidden="true" className="text-emerald-600" />
        MCP Headers ({inputs.length})
      </button>
    ) : (
      <div className={`pointer-events-auto w-[min(16rem,calc(100vw-2rem))] animate-in rounded-[10px] border border-slate-200 bg-white p-3 ${FLOATING_SHADOW} duration-200 fade-in slide-in-from-bottom-2 zoom-in-95`}>
        <div className="mb-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Server aria-hidden="true" className="h-4 w-4 text-emerald-600" />
            <h3 className="text-pane-body font-semibold text-slate-900">MCP Headers</h3>
          </div>
          <button type="button" onClick={() => onMinimizedChange(true)} aria-label="Minimize MCP headers"
            className={`${WORKSTATION_GHOST_SMALL_BUTTON_CLASS} -mr-1 w-7 px-0`}>
            <Minus aria-hidden="true" />
          </button>
        </div>
        <div className="app-scrollbar grid max-h-56 grid-cols-1 gap-2.5 overflow-y-auto p-0.5">
          {inputs.map(header => (
            <label key={header.key} className="grid gap-[5px]">
              <span className="flex items-center gap-1.5 text-pane-meta font-semibold text-slate-700">
                {header.label || header.key}
                {header.required
                  ? <span className="font-normal text-red-600">required</span>
                  : <span className="font-normal text-slate-400">optional</span>}
              </span>
              <input type="text" value={values[header.key] || ""} onChange={event => onChange(header.key, event.target.value)}
                placeholder={`Value for ${header.label || header.key}`} disabled={disabled}
                className="h-[30px] w-full min-w-0 rounded-[7px] border border-slate-300 bg-white px-2.5 font-mono text-pane-meta text-slate-900 transition-[border-color,box-shadow] placeholder:text-slate-400 hover:border-slate-400 focus:border-slate-500 focus:outline-none focus:ring-3 focus:ring-slate-200 disabled:cursor-not-allowed disabled:bg-slate-100" />
            </label>
          ))}
        </div>
      </div>
    )}
  </div>;
}

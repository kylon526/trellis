"use client";
import Link from "next/link";
import { useEffect, useId, useMemo, useState } from "react";
import { ArrowRight, ChevronRight, CircleCheck, KeyRound, Loader2, MessageSquareReply, Play, RotateCcw, TriangleAlert, Waypoints } from "lucide-react";
import { STATUS_CHIP_CLASS } from "@/src/features/authoring/releases/ui/ReleaseWorkbench";
import { CONFIG_HELP_CLASS, CONFIG_LABEL_CLASS, SNAPSHOT_PRE_CLASS, configControlClass } from "@/src/features/authoring/workspace/ui/SettingsForm";
import { WORKSTATION_BUTTON_CLASS, WORKSTATION_GHOST_BUTTON_CLASS, WORKSTATION_PRIMARY_BUTTON_CLASS, WORKSTATION_SMALL_BUTTON_CLASS } from "@/src/features/authoring/workspace/ui/WorkstationHeader";
import { buildProjectHref } from "@/src/features/platform";
import type { SkillRelease, StructuredSchemaDefinition } from "@/src/features/authoring";
import { buildSkillInput, getSkillInputFields, getTriggerPayload, SkillInputFields, type SkillInputDraft } from "@/src/features/execution/sandbox";
import type { AppRecord } from "../types";
import { appRequest } from "./api";
import type { ReleaseOption } from "./AppEditorPage";

type RuntimeResult = {
  status: "completed" | "interrupted"; runId: string; interruptId?: string;
  interrupt?: { node: string; nodeLabel?: string; feedbackRequest?: string };
  result?: unknown; message?: string; structuredResponse?: unknown;
};
const CARD_CLASS = "min-w-0 rounded-[10px] border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)]";
const CARD_HEADER_CLASS = "flex min-h-11 flex-wrap items-center gap-2 border-b border-slate-100 px-3.5 py-2";

type SkillInputSchema = { url: string; payload?: StructuredSchemaDefinition; error?: string };

export function AppPreview({ app, options, disabled, onOpenComposition }: { app: AppRecord; options: ReleaseOption[]; disabled: boolean; onOpenComposition: () => void }) {
  const [entry, setEntry] = useState(app.composition_json.entry_points[0]?.id ?? "");
  const [threadId, setThreadId] = useState(() => crypto.randomUUID());
  const [input, setInput] = useState("");
  const [inputDraft, setInputDraft] = useState<SkillInputDraft>({});
  const [inputErrors, setInputErrors] = useState<Record<string, string>>({});
  const inputId = useId();
  // Skill entry points take structured input defined by the pinned release's trigger.
  const point = app.composition_json.entry_points.find(candidate => candidate.id === entry);
  const skillRelease = point?.kind === "skill" ? options.find(option => option.kind === "skill" && option.id === point.release_id) : undefined;
  const schemaUrl = skillRelease ? `/api/projects/${app.project_id}/skills/${skillRelease.resource_id}/releases/${skillRelease.id}` : undefined;
  const [loadedSchema, setLoadedSchema] = useState<SkillInputSchema>();
  useEffect(() => {
    if (!schemaUrl) return;
    let active = true;
    appRequest<{ release: SkillRelease }>(schemaUrl)
      .then(({ release }) => { if (active) setLoadedSchema({ url: schemaUrl, payload: getTriggerPayload(release.execution_manifest_json.graph_topology.nodes) ?? {} }); })
      .catch(error => { if (active) setLoadedSchema({ url: schemaUrl, error: error instanceof Error ? error.message : "Could not load this Skill's input fields." }); });
    return () => { active = false; };
  }, [schemaUrl]);
  const schema = loadedSchema?.url === schemaUrl ? loadedSchema : undefined;
  const skillPayload = schema?.payload;
  const inputFields = useMemo(() => getSkillInputFields(skillPayload), [skillPayload]);
  const [headers, setHeaders] = useState("{}");
  const [pending, setPending] = useState<{ runId: string; interruptId: string }>();
  const [result, setResult] = useState<RuntimeResult>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const takesStructuredInput = point?.kind === "skill" && !pending;
  const schemaError = point?.kind === "skill" && !skillRelease ? "This entry point's Skill release is unavailable." : schema?.error;
  const schemaReady = !takesStructuredInput || !!skillPayload;
  function reset() { setThreadId(crypto.randomUUID()); setPending(undefined); setResult(undefined); setMessage(""); setError(""); setInputErrors({}); }
  const url = entry ? `/api/apps/${app.id}/preview/${entry}/run` : `/api/apps/${app.id}/preview/{entryPointId}/run`;
  const hasOutput = busy || !!error || !!message || !!result;
  return <section aria-label="App preview" className="mx-auto grid w-full max-w-[1120px] gap-4 px-6 pb-12 pt-5 max-sm:px-3.5 max-sm:pb-8 max-sm:pt-3">
    <div>
      <h2 className="text-pane-title font-[650] tracking-[-.01em] text-slate-900">Preview</h2>
      <p className="mt-[3px] max-w-[68ch] text-pane-meta text-slate-500">Test the saved working composition. Changing the composition or entry point starts a new conversation.</p>
    </div>
    {disabled && <p role="note" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-[9px] text-pane-meta text-amber-900">
      <TriangleAlert aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />Save or discard composition changes before testing.
    </p>}

    {!entry ? <div className={`${CARD_CLASS} flex flex-col items-center gap-3 px-6 py-10 text-center`}>
      <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl border border-[var(--entity-100)] bg-[var(--entity-50)] text-[var(--entity-600)]"><Waypoints className="h-5 w-5" /></span>
      <p className="text-pane-section font-[650] text-slate-900">No callable resources are attached</p>
      <p className="max-w-sm text-pane-meta text-slate-500">Add and save an entry point to test this App.</p>
      <button type="button" className={WORKSTATION_BUTTON_CLASS} onClick={onOpenComposition}>Open composition</button>
    </div> : <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <form aria-label="Preview request" className={CARD_CLASS} onSubmit={async event => {
        event.preventDefault();
        let requestInput: unknown = input;
        if (takesStructuredInput) {
          if (!skillPayload) return;
          const built = buildSkillInput(skillPayload, inputDraft);
          if (!built.ok) {
            setInputErrors(built.errors);
            const firstInvalid = inputFields.findIndex(field => built.errors[field.name]);
            document.getElementById(`${inputId}-field-${firstInvalid}`)?.focus();
            return;
          }
          setInputErrors({});
          requestInput = built.value;
        }
        setBusy(true); setError(""); setMessage("");
        let started = false;
        try {
          const mcpHeaders: unknown = JSON.parse(headers);
          const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
            threadId, mcpHeaders, ...(pending ? { resume: { ...pending, data: input } } : { input: requestInput }),
          }) });
          if (!response.ok) {
            const failure = await response.json();
            if (failure.error?.code === "PREVIEW_COMPOSITION_CHANGED" || failure.error?.code === "RUNTIME_TARGET_MISMATCH") reset();
            throw new Error(failure.error?.message ?? failure.error ?? "Preview failed.");
          }
          started = true;
          let completed: RuntimeResult | undefined;
          if (response.headers.get("content-type")?.includes("text/event-stream")) {
            const reader = response.body!.getReader(), decoder = new TextDecoder();
            let buffer = "";
            while (true) {
              const chunk = await reader.read(); buffer += decoder.decode(chunk.value, { stream: !chunk.done });
              let boundary: number;
              while ((boundary = buffer.indexOf("\n\n")) >= 0) {
                const frame = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
                if (!frame.startsWith("data: ")) continue;
                const data = JSON.parse(frame.slice(6));
                if (data.type === "error") throw new Error(data.error?.message ?? "The App run failed.");
                if (data.type === "message") setMessage(previous => (data.chunk?.replace ? "" : previous) + (typeof data.chunk === "string" ? data.chunk : data.chunk?.text ?? ""));
                if (data.type === "done") completed = data;
              }
              if (chunk.done) break;
            }
          } else completed = await response.json();
          if (!completed || !["completed", "interrupted"].includes(completed.status)) throw new Error("The preview ended without a result. Start a new conversation.");
          setResult(completed);
          setPending(completed.status === "interrupted" && completed.interruptId ? { runId: completed.runId, interruptId: completed.interruptId } : undefined);
          setInput("");
        } catch (error) {
          if (started) { setPending(undefined); setThreadId(crypto.randomUUID()); }
          setError(error instanceof Error ? error.message : "Preview failed.");
        } finally { setBusy(false); }
      }}>
        <div className={CARD_HEADER_CLASS}>
          <h3 className="text-pane-section font-[650] text-slate-900">Request</h3>
          <span className="ml-auto truncate font-mono text-pane-caption text-slate-400" title={`Conversation ${threadId}`}>thread {threadId.slice(0, 8)}</span>
        </div>
        <div className="grid gap-3.5 p-3.5">
          <label className="block"><span className={CONFIG_LABEL_CLASS}>Preview entry point</span>
            <select className={configControlClass()} disabled={busy || disabled} value={entry} onChange={event => { setEntry(event.target.value); setInputDraft({}); reset(); }}>
              {app.composition_json.entry_points.map(point => <option key={point.id} value={point.id}>{point.id} · {point.kind === "agent" ? "Agent" : "Skill"}</option>)}
            </select></label>
          <div className="flex min-w-0 items-center gap-2 rounded-[7px] border border-slate-200 bg-slate-50 px-2.5 py-[7px]">
            <span className="rounded-[4px] bg-emerald-50 px-1.5 py-px font-mono text-pane-caption font-bold text-emerald-700 ring-1 ring-emerald-200">POST</span>
            <code className="min-w-0 truncate font-mono text-pane-meta text-slate-700" title={url}>{url}</code>
          </div>
          {takesStructuredInput ? <fieldset className="grid min-w-0 gap-3">
            <legend className={CONFIG_LABEL_CLASS}>Skill input</legend>
            {schemaError ? <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-pane-meta text-red-800">{schemaError}</p>
              : !skillPayload ? <p role="status" className="inline-flex items-center gap-1.5 text-pane-meta text-slate-500"><Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />Loading input fields…</p>
                : <SkillInputFields idPrefix={inputId} fields={inputFields} draft={inputDraft} errors={inputErrors} disabled={busy || disabled}
                  onChange={(name, value) => {
                    setInputDraft(previous => ({ ...previous, [name]: value }));
                    setInputErrors(previous => { const next = { ...previous }; delete next[name]; return next; });
                  }} />}
          </fieldset> : <label className="block">
            <span className={CONFIG_LABEL_CLASS}>{pending ? "Answer to pending interrupt" : "Preview input"}</span>
            <textarea rows={6} className={`${configControlClass({ multiline: true })} resize-y`} value={input} onChange={event => setInput(event.target.value)} disabled={busy || disabled}
              placeholder={pending ? "Reply to continue the run" : "What should this entry point handle?"} />
          </label>}
          <details className="group rounded-[7px] border border-slate-200">
            <summary className="flex h-9 cursor-pointer list-none items-center gap-2 px-2.5 text-pane-meta font-semibold text-slate-700 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 text-slate-400 transition-transform group-open:rotate-90" />Connection headers
              <span className="ml-auto font-normal text-slate-400">optional</span>
            </summary>
            <div className="border-t border-slate-100 p-2.5">
              <textarea rows={4} className={`${configControlClass({ multiline: true, mono: true })} resize-y`} aria-label="Connection headers" value={headers} onChange={event => setHeaders(event.target.value)} disabled={busy || disabled} />
              <p className={CONFIG_HELP_CLASS}>Declared runtime headers as JSON keyed by connection ID. Credentials and fixed headers can’t be overridden.</p>
            </div>
          </details>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-3.5 py-2.5">
          <button type="button" className={WORKSTATION_GHOST_BUTTON_CLASS} onClick={reset} disabled={busy}><RotateCcw aria-hidden="true" />New conversation</button>
          <button type="submit" className={WORKSTATION_PRIMARY_BUTTON_CLASS} disabled={busy || disabled || !schemaReady}>
            {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : pending ? <MessageSquareReply aria-hidden="true" /> : <Play aria-hidden="true" />}
            {busy ? "Running…" : pending ? "Resume preview" : "Run preview"}
          </button>
        </div>
      </form>

      <div className={CARD_CLASS}>
        <div className={CARD_HEADER_CLASS}>
          <h3 className="text-pane-section font-[650] text-slate-900">Response</h3>
          {busy ? <span className="ml-auto inline-flex items-center gap-1.5 text-pane-meta text-slate-500"><Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />Running</span>
            : result?.status === "completed" ? <span className={`${STATUS_CHIP_CLASS} ml-auto border-emerald-200 bg-emerald-50 text-emerald-700`}><CircleCheck aria-hidden="true" className="h-3 w-3" />Completed</span>
              : result?.status === "interrupted" ? <span className={`${STATUS_CHIP_CLASS} ml-auto border-amber-200 bg-amber-50 text-amber-800`}>Waiting for input</span> : null}
        </div>
        <div aria-live="polite" className="grid gap-3 p-3.5">
          {!hasOutput && <p className="py-8 text-center text-pane-meta text-slate-400">Run the preview to see the response here.</p>}
          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-pane-meta text-red-800">{error}</p>}
          {result?.status === "interrupted" && <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-pane-meta text-amber-900">Waiting for input: {result.interrupt?.feedbackRequest || result.interrupt?.nodeLabel || result.interrupt?.node}</p>}
          {message && <p className="whitespace-pre-wrap text-pane-body leading-relaxed text-slate-800">{message}</p>}
          {result && <div className="overflow-hidden rounded-[7px] border border-slate-200">
            <p className="border-b border-slate-200 bg-white px-3 py-1.5 text-pane-caption font-semibold text-slate-500">Raw result</p>
            <pre aria-label="Preview result" className={SNAPSHOT_PRE_CLASS}>{JSON.stringify(result, null, 2)}</pre>
          </div>}
        </div>
      </div>
    </div>}

    <div className={`${CARD_CLASS} flex flex-wrap items-center gap-3 p-3.5`}>
      <KeyRound aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--entity-500)]" />
      <p className="min-w-0 flex-1 text-pane-meta text-slate-600">External callers authenticate preview calls with this App’s preview credential. Create and revoke it on the Keys page.</p>
      <Link className={WORKSTATION_SMALL_BUTTON_CLASS} href={`${buildProjectHref(app.project_id, "keys")}?app=${app.id}&release=preview`}>Manage preview credential<ArrowRight aria-hidden="true" /></Link>
    </div>
  </section>;
}

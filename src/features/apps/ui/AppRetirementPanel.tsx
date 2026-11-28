"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, CalendarClock } from "lucide-react";
import { ConfirmationDialog } from "@/src/components/ui/ConfirmationDialog";
import { STATUS_CHIP_CLASS } from "@/src/features/authoring/releases/ui/ReleaseWorkbench";
import { CONFIG_LABEL_CLASS, configControlClass } from "@/src/features/authoring/workspace/ui/SettingsForm";
import { WORKSTATION_BUTTON_CLASS, WORKSTATION_GHOST_BUTTON_CLASS, WORKSTATION_SMALL_BUTTON_CLASS } from "@/src/features/authoring/workspace/ui/WorkstationHeader";
import type { AppReleaseLifecycle } from "../types";
import { formatInstant, localTimeZone, timeZoneOptions, zonedDeadlineToInstant } from "../retirement";
import { appRequest } from "./api";

type Status = AppReleaseLifecycle["status"];
const STATUS_LABEL: Record<Status, string> = { published: "Published", retiring: "Retiring", retired: "Retired" };
const STATUS_CHIP: Record<Status, string> = {
  published: "border-emerald-200 bg-emerald-50 text-emerald-700",
  retiring: "border-amber-200 bg-amber-50 text-amber-800",
  retired: "border-slate-300 bg-slate-100 text-slate-700",
};
const MAX_TIMER_MS = 2 ** 31 - 1;

function keyCount(count: number) {
  return `${count} active production key${count === 1 ? "" : "s"}`;
}

/** Loads a release's lifecycle, reloading when a scheduled deadline passes. */
export function useAppReleaseLifecycle(projectId: string, appId: string, releaseId: string) {
  const url = `/api/projects/${projectId}/apps/${appId}/releases/${releaseId}/lifecycle`;
  const [lifecycle, setLifecycle] = useState<AppReleaseLifecycle>();
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    try { setLifecycle((await appRequest<{ lifecycle: AppReleaseLifecycle }>(url)).lifecycle); setError(""); }
    catch (error) { setError(error instanceof Error ? error.message : "Could not load the release lifecycle."); }
  }, [url]);
  useEffect(() => {
    let active = true;
    appRequest<{ lifecycle: AppReleaseLifecycle }>(url)
      .then(({ lifecycle }) => { if (active) setLifecycle(lifecycle); })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [url]);
  const deadline = lifecycle?.status === "retiring" ? lifecycle.retire_at : null;
  useEffect(() => {
    if (!deadline) return;
    const delay = new Date(deadline).getTime() - Date.now() + 1000;
    if (delay > MAX_TIMER_MS) return;
    const timer = setTimeout(() => void reload(), Math.max(delay, 0));
    return () => clearTimeout(timer);
  }, [deadline, reload]);
  return { lifecycle, error, reload, setLifecycle };
}

/** Retire release: immediate without active production keys, otherwise at a required future deadline. */
export function AppRetirementPanel({ projectId, appId, releaseId, version, lifecycle, loadError, onChange, onReload }: {
  projectId: string; appId: string; releaseId: string; version: number;
  lifecycle?: AppReleaseLifecycle; loadError: string; onChange: (lifecycle: AppReleaseLifecycle) => void;
  /** Refreshes after a rejected change, such as keys issued or revoked elsewhere. */
  onReload: () => Promise<void>;
}) {
  const url = `/api/projects/${projectId}/apps/${appId}/releases/${releaseId}/retirement`;
  const [scheduling, setScheduling] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [timeZone, setTimeZone] = useState(localTimeZone);
  const [confirm, setConfirm] = useState<"immediate" | "scheduled" | "cancel">();
  const zones = useMemo(() => timeZoneOptions(timeZone), [timeZone]);
  const instant = date && time ? zonedDeadlineToInstant({ date, time, timeZone }) : null;
  // Re-evaluated on each render so the preview flags a deadline that has just passed; the server re-checks it.
  // eslint-disable-next-line react-hooks/purity
  const deadlineProblem = !date || !time ? "" : !instant ? "That time does not exist in the selected timezone." : instant.getTime() <= Date.now() ? "Choose a future date and time." : "";
  const activeKeys = lifecycle?.active_key_count ?? 0;

  const change = async (init: RequestInit) => {
    try { onChange((await appRequest<{ lifecycle: AppReleaseLifecycle }>(url, init)).lifecycle); setScheduling(false); }
    catch (error) { void onReload(); throw error; }
  };
  const retire = (deadline: { date: string; time: string; timeZone: string } | null) => change({ method: "POST", body: JSON.stringify({ deadline }) });

  return <section aria-label="Release retirement" className="min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <h3 className="text-pane-section font-[650] text-slate-900">Release lifecycle</h3>
      {lifecycle ? <span className={`${STATUS_CHIP_CLASS} ${STATUS_CHIP[lifecycle.status]}`}><span className="sr-only">Status: </span>{STATUS_LABEL[lifecycle.status]}</span>
        : !loadError && <p role="status" className="text-pane-meta text-slate-500">Loading lifecycle…</p>}
    </div>
    {loadError && <p role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-pane-meta text-red-800">{loadError}</p>}

    {lifecycle?.status === "published" && <div className="mt-2.5 rounded-[9px] border border-slate-200 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="min-w-0 flex-1 text-pane-meta text-slate-500">
          <span className="font-semibold text-slate-800">{activeKeys ? keyCount(activeKeys) : "No active production keys"}</span>
          {" · "}{activeKeys ? "Retiring needs a deadline; existing keys work until then." : "Retiring takes effect immediately."}
        </p>
        {!scheduling && <button type="button" className={`${WORKSTATION_SMALL_BUTTON_CLASS} shrink-0`} onClick={() => activeKeys ? setScheduling(true) : setConfirm("immediate")}>
          <Archive aria-hidden="true" />Retire release
        </button>}
      </div>
      {scheduling && <form aria-label="Retirement deadline" className="mt-3 grid gap-3 border-t border-slate-100 pt-3" onSubmit={event => { event.preventDefault(); if (instant && !deadlineProblem) setConfirm("scheduled"); }}>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.6fr)]">
          <label className="block min-w-0"><span className={CONFIG_LABEL_CLASS}>Retirement date</span>
            <input type="date" required className={configControlClass()} value={date} onChange={event => setDate(event.target.value)} /></label>
          <label className="block min-w-0"><span className={CONFIG_LABEL_CLASS}>Retirement time</span>
            <input type="time" required className={configControlClass()} value={time} onChange={event => setTime(event.target.value)} /></label>
          <label className="block min-w-0"><span className={CONFIG_LABEL_CLASS}>Timezone</span>
            <select required className={configControlClass()} value={timeZone} onChange={event => setTimeZone(event.target.value)}>
              {zones.map(zone => <option key={zone} value={zone}>{zone}</option>)}
            </select></label>
        </div>
        <p aria-live="polite" className={`text-pane-meta ${deadlineProblem ? "text-red-700" : "text-slate-600"}`}>
          {deadlineProblem || (instant ? <>Production access ends <strong className="font-semibold text-slate-900">{formatInstant(instant, timeZone)}</strong> · {instant.toISOString().slice(0, 16).replace("T", " ")} UTC</> : "Choose a date, time, and timezone.")}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={WORKSTATION_BUTTON_CLASS} disabled={!instant || !!deadlineProblem}>Review retirement</button>
          <button type="button" className={WORKSTATION_GHOST_BUTTON_CLASS} onClick={() => setScheduling(false)}>Keep published</button>
        </div>
      </form>}
    </div>}

    {lifecycle?.status === "retiring" && lifecycle.retire_at && <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[9px] border border-amber-200 bg-amber-50/60 px-3 py-2.5">
      <CalendarClock aria-hidden="true" className="h-4 w-4 shrink-0 text-amber-700" />
      <p className="min-w-0 flex-1 text-pane-meta text-slate-600">
        <span className="font-semibold text-slate-800">Retires {formatInstant(lifecycle.retire_at, lifecycle.retire_time_zone ?? undefined)}</span>
        {" · "}{keyCount(activeKeys)} remaining; new keys are blocked.
      </p>
      <button type="button" className={`${WORKSTATION_SMALL_BUTTON_CLASS} shrink-0`} onClick={() => setConfirm("cancel")}>Cancel retirement</button>
    </div>}

    {lifecycle?.status === "retired" && lifecycle.retired_at && <p className="mt-2.5 rounded-[9px] border border-slate-200 bg-slate-50 px-3 py-2.5 text-pane-meta text-slate-600">
      <span className="font-semibold text-slate-800">Retired {formatInstant(lifecycle.retired_at)}</span>{" · "}Retirement is final.
    </p>}

    {confirm === "immediate" && <ConfirmationDialog title={`Retire v${version} now?`} confirmLabel="Retire release" pendingLabel="Retiring…"
      description="No active production keys remain, so this version retires immediately. Retirement is final: it can no longer receive production keys or accept production execution."
      onClose={() => setConfirm(undefined)} onConfirm={() => retire(null)} />}
    {confirm === "scheduled" && instant && <ConfirmationDialog title={`Schedule retirement of v${version}?`} confirmLabel="Start retirement" pendingLabel="Starting…"
      description="New production keys are blocked starting now. Existing keys keep working until the deadline."
      onClose={() => setConfirm(undefined)} onConfirm={() => retire({ date, time, timeZone })}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        <dt className="font-semibold">Deadline</dt><dd>{formatInstant(instant, timeZone)}</dd>
        <dt className="font-semibold">Active keys</dt><dd>{keyCount(activeKeys)}</dd>
      </dl>
    </ConfirmationDialog>}
    {confirm === "cancel" && <ConfirmationDialog intent="save" title={`Cancel retirement of v${version}?`} confirmLabel="Cancel retirement" pendingLabel="Cancelling…"
      description="The deadline is cleared and production key issuance reopens. Revoked or expired keys are not restored."
      onClose={() => setConfirm(undefined)} onConfirm={() => change({ method: "DELETE" })} />}
  </section>;
}

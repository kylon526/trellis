"use client";

import Link from "next/link";
import React, { useEffect, useRef, useState } from "react";
import { Loader2, Lock, Play, Save, Sparkles, Tag } from "lucide-react";
import type { ReleaseMetadata } from "../types";
import {
  formatReleaseDate,
  WORKSTATION_BUTTON_CLASS,
  WORKSTATION_PRIMARY_BUTTON_CLASS,
  WORKSTATION_SMALL_BUTTON_CLASS,
} from "../../workspace/ui/WorkstationHeader";
import { ReleaseNotes } from "./ReleaseNotes";
import type { ReleaseDetailState, ReleaseListState } from "./useResourceReleases";

/**
 * Release history, composer, and read-only context pieces shared by the Skill
 * and Agent workstations. Resource-specific inspectors supply the frozen body.
 */

export type WorkingCopySummary = { revision?: number; isDirty: boolean; isSaving: boolean; isNew: boolean };

export const STATUS_CHIP_CLASS = "inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-full border px-[7px] text-pane-caption font-semibold";
const LATEST_CHIP = <span className={`${STATUS_CHIP_CLASS} border-emerald-200 bg-emerald-50 text-emerald-700`}>Latest</span>;
const LINK_BUTTON_CLASS = "rounded-sm font-semibold text-[var(--entity-700)] hover:underline hover:underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)]";

export function releaseTitle(release: ReleaseMetadata) {
  return release.changelog.trim().split("\n")[0] || "No summary";
}

export function latestRelease(releases: ReleaseMetadata[]) {
  return releases.reduce<ReleaseMetadata | null>((current, release) => !current || release.version > current.version ? release : current, null);
}

export function workingRevisionText(working: WorkingCopySummary) {
  return working.isNew ? "Not saved yet"
    : `${working.revision ? `rev ${working.revision}` : "Saved"}${working.isDirty ? " + unsaved edits" : ""}`;
}

export function ReadOnlyReleaseBanner({ what, version, release, testId, onBack }: {
  what: string; version?: number; release?: ReleaseMetadata; testId: string; onBack: () => void;
}) {
  return <div role="note" aria-label="Read-only release" data-testid={testId}
    className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-slate-200 bg-slate-50 px-3.5 py-[7px] text-pane-meta text-slate-700">
    <Lock aria-hidden="true" className="h-3.5 w-3.5 text-slate-500" />
    <span className="min-w-40 flex-1 max-sm:basis-full">
      <b>{version ? `v${version}` : "This release"}</b> {what} is frozen and read-only.
      {release && <> Released {formatReleaseDate(release.created_at)} from saved rev {release.source_revision}. Release ID <code className="font-mono text-pane-caption break-all">{release.id}</code></>}
    </span>
    <button type="button" className={LINK_BUTTON_CLASS} onClick={onBack}>Back to working copy</button>
  </div>;
}

/** Loading and failure bodies for an exact release; never falls back to working state. */
export function ReleaseContextPending({ detail, version, onRetry, onBack }: {
  detail: ReleaseDetailState<ReleaseMetadata> | null; version?: number; onRetry: () => void; onBack: () => void;
}) {
  const label = version ? `v${version}` : "the selected release";
  if (detail?.status === "error") {
    return <div role="alert" className="m-6 max-w-xl rounded-lg border border-red-200 bg-red-50 p-4 text-pane-body text-red-800">
      <p className="font-semibold">Could not load {label}.</p>
      <p className="mt-1">{detail.message} The working copy is unchanged.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={WORKSTATION_BUTTON_CLASS} onClick={onRetry}>Retry release</button>
        <button type="button" className={WORKSTATION_BUTTON_CLASS} onClick={onBack}>Back to working copy</button>
      </div>
    </div>;
  }
  // Matches the themed spinner of catalog and editor loading states.
  return <p role="status" className="flex items-center justify-center gap-2 py-10 text-pane-body font-medium text-slate-500">
    <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-[var(--entity-500)]" />Loading {label}…
  </p>;
}

export type GeneratedReleaseText = { changelog: string; releaseNotes: string };

/**
 * Release form. With `generate`, it drafts the changelog summary and notes as
 * soon as the saved revision can be released, without replacing anything the
 * author has typed; `regenerate` is true once the author asks for a new draft.
 * `generate` must be stable across renders (e.g. useCallback). The form is a
 * view's default body, so it takes focus only with `autoFocus`.
 */
export function ReleaseComposer({ id, resourceLabel, freezes, nextVersion, working, onSaveWorking, onCreate, generate, autoFocus = false }: {
  id: string; resourceLabel: string; freezes: string; nextVersion: number | null; working: WorkingCopySummary;
  onSaveWorking: () => void; onCreate: (changelog: string, releaseNotes: string) => Promise<string | null>;
  generate?: (signal: AbortSignal, options: { regenerate: boolean }) => Promise<GeneratedReleaseText>; autoFocus?: boolean;
}) {
  const [changelog, setChangelog] = useState("");
  const [notes, setNotes] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{ key: string; error?: string }>();
  const edited = useRef({ changelog: false, notes: false });
  const summaryRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (autoFocus) summaryRef.current?.focus(); }, [autoFocus]);
  const blocked = working.isNew || working.isDirty || working.isSaving || !working.revision;
  const draftKey = generate && !blocked ? `${working.revision}:${attempt}` : null;
  const drafting = draftKey !== null && settled?.key !== draftKey;
  useEffect(() => {
    if (!draftKey || !generate) return;
    const controller = new AbortController();
    generate(controller.signal, { regenerate: attempt > 0 }).then(text => {
      if (controller.signal.aborted) return;
      if (!edited.current.changelog) setChangelog(text.changelog);
      if (!edited.current.notes) setNotes(text.releaseNotes);
      setSettled({ key: draftKey });
    }, (failure: unknown) => {
      if (!controller.signal.aborted) setSettled({ key: draftKey, error: failure instanceof Error ? failure.message : "Could not draft release notes." });
    });
    return () => controller.abort();
  }, [attempt, draftKey, generate]);
  const draftError = draftKey !== null && settled?.key === draftKey ? settled.error : undefined;
  const redraft = () => { edited.current = { changelog: false, notes: false }; setAttempt(value => value + 1); };
  const label = nextVersion ? `Create v${nextVersion}` : "Create release";
  return <form aria-label="Create release" id={id} className="max-w-[640px]" onSubmit={async event => {
    event.preventDefault();
    if (blocked || creating) return;
    setCreating(true); setError("");
    const failure = await onCreate(changelog, notes);
    setCreating(false);
    if (failure) setError(failure);
  }}>
    <h3 className="text-pane-title font-[650] tracking-[-.01em] text-slate-900">{label}</h3>
    <p className="mb-4 mt-[3px] text-pane-meta text-slate-500">
      {working.revision && !working.isNew ? `Freezes saved revision ${working.revision}` : "Freezes the saved working copy"} — {freezes}. Released versions can’t be edited.
    </p>
    {generate && !blocked && <div role="status" className={`mb-3 flex min-h-[38px] flex-wrap items-center gap-2.5 rounded-lg border px-3 py-1.5 text-pane-meta ${draftError ? "border-red-200 bg-red-50 text-red-800" : "border-[var(--entity-100)] bg-[var(--entity-50)] text-slate-700"}`}>
      {drafting ? <Loader2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--entity-600)]" /> : !draftError && <Sparkles aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-[var(--entity-600)]" />}
      <span className="min-w-44 flex-1">{drafting ? "Drafting from the changes since the last release…"
        : draftError ? draftError : "Drafted from the changes since the last release. Review before creating."}</span>
      {!drafting && <button type="button" className={WORKSTATION_SMALL_BUTTON_CLASS} onClick={redraft}>
        <Sparkles aria-hidden="true" />{draftError ? "Try again" : "Regenerate"}
      </button>}
    </div>}
    {blocked && <div role="status" className="mb-3 flex flex-wrap items-center gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-[9px] text-pane-meta text-amber-900">
      <span className="min-w-44 flex-1">{working.isNew
        ? `Save this ${resourceLabel} before creating a release.`
        : "Save your working changes before creating a release. Releases freeze saved revisions only; your editor draft is preserved."}</span>
      <button type="button" className={WORKSTATION_SMALL_BUTTON_CLASS} disabled={working.isSaving} onClick={onSaveWorking}>
        {working.isSaving ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Save aria-hidden="true" />}{working.isSaving ? "Saving…" : "Save changes"}
      </button>
    </div>}
    <div className="grid gap-3" aria-busy={drafting || undefined}>
      <label className="block text-pane-meta font-semibold text-slate-700">Changelog summary
        <input ref={summaryRef} className="app-input mt-1.5 font-normal" value={changelog} maxLength={20000}
          placeholder={drafting && !changelog ? "Drafting…" : "e.g. Add editor review for detailed briefs"}
          onChange={event => { edited.current.changelog = true; setChangelog(event.target.value); }} /></label>
      <label className="block text-pane-meta font-semibold text-slate-700">Release notes <span className="font-normal text-slate-400">optional</span>
        <textarea className="app-input mt-1.5 font-normal" rows={generate ? 7 : 3} maxLength={20000} value={notes}
          placeholder={drafting && !notes ? "Drafting…" : "What changed and why"}
          onChange={event => { edited.current.notes = true; setNotes(event.target.value); }} /></label>
    </div>
    {error && <p role="alert" className="mt-3 text-pane-meta text-red-700">{error}</p>}
    <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3.5">
      <button type="submit" className={WORKSTATION_PRIMARY_BUTTON_CLASS} disabled={blocked || creating}>
        {creating ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Tag aria-hidden="true" />}{creating ? "Creating release…" : label}
      </button>
    </div>
  </form>;
}

/**
 * Heading, changelog summary, and notes for one release. `openAction` returns
 * to the resource's primary view; `children` renders the frozen snapshot body.
 * Release notes show only when present.
 */
export function ReleaseInspector({ release, latestVersion, testHref, openAction, children }: {
  release: ReleaseMetadata; latestVersion: number; testHref?: string; openAction?: React.ReactNode; children: React.ReactNode;
}) {
  return <article aria-label={`Release v${release.version}`}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="flex flex-wrap items-center gap-2 text-pane-title font-[650] tracking-[-.01em] text-slate-900">v{release.version}
          <span className={`${STATUS_CHIP_CLASS} border-transparent bg-slate-100 text-slate-700`}><Lock aria-hidden="true" className="h-[11px] w-[11px]" />Read-only</span>
          {release.version === latestVersion && LATEST_CHIP}
        </h2>
        <p className="mt-[3px] text-pane-meta text-slate-500">{releaseTitle(release)}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {openAction}
        {testHref && <Link className={WORKSTATION_BUTTON_CLASS} href={testHref} title={`Open Playground pinned to release ${release.id}`}><Play aria-hidden="true" />Test v{release.version}</Link>}
      </div>
    </div>
    {release.release_notes && <div className="mt-4"><h4 className="mb-1 text-pane-caption font-[650] text-slate-700">Release notes</h4>
      <ReleaseNotes>{release.release_notes}</ReleaseNotes></div>}
    {children}
  </article>;
}

/** Frame for a frozen snapshot inside a release inspector. */
export function FrozenSnapshotFrame({ summary, children }: { summary: React.ReactNode; children: React.ReactNode }) {
  return <section aria-label="Frozen snapshot" className="mt-4 overflow-hidden rounded-[9px] border border-slate-200">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2 text-pane-meta font-semibold text-slate-700">
      <span>Frozen snapshot</span>
      <span className="font-medium text-slate-500">{summary}</span>
    </div>
    {children}
  </section>;
}

/** Release history list beside the selected release, or the composer for the working copy. */
export function ReleasesLayout({ list, selectedReleaseId, working, onSelect, onRetryList, children }: {
  list: ReleaseListState; selectedReleaseId: string | null; working: WorkingCopySummary;
  onSelect: (releaseId: string | null) => void; onRetryList: () => void; children: React.ReactNode;
}) {
  const latest = latestRelease(list.releases);
  const latestVersion = latest?.version ?? 0;
  const revisionsSince = latest && working.revision ? working.revision - latest.source_revision : null;
  const workingText = workingRevisionText(working);

  return <div className="grid h-full min-h-0 md:grid-cols-[300px_minmax(0,1fr)] max-md:grid-rows-[auto_minmax(0,1fr)]">
    <nav aria-label="Release history" className="app-scrollbar min-h-0 overflow-auto border-slate-200 bg-[#fcfdfe] md:border-r max-md:overflow-visible max-md:border-b">
      <div className="flex items-center justify-between px-3.5 pb-2 pt-3 text-pane-caption text-slate-500 max-md:hidden">
        <span>{list.status === "ready" ? `${list.releases.length} release${list.releases.length === 1 ? "" : "s"}` : "Releases"}</span><span>Newest first</span>
      </div>
      <button type="button" aria-current={!selectedReleaseId ? "true" : undefined} onClick={() => onSelect(null)}
        className={`mx-2 mb-1.5 flex w-[calc(100%-16px)] items-start gap-2 rounded-lg border border-dashed px-2.5 py-[9px] text-left text-pane-meta text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-[var(--entity-500)] max-md:mt-2.5 ${!selectedReleaseId ? "border-[var(--entity-300)] bg-white" : "border-slate-300"}`}>
        <span aria-hidden="true" className="mt-[5px] h-[7px] w-[7px] shrink-0 rounded-full bg-[var(--entity-500)]" />
        <span><b className="font-semibold text-slate-700">Working copy</b> · {workingText}
          {latest && revisionsSince !== null && revisionsSince >= 0 && <><br />{revisionsSince} saved revision{revisionsSince === 1 ? "" : "s"} since v{latest.version}</>}</span>
      </button>
      {list.status === "error" && <div role="alert" className="mx-2 mb-2 rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-pane-meta text-red-800">
        {list.message} <button type="button" className="font-semibold underline" onClick={onRetryList}>Retry releases</button></div>}
      {list.status === "loading" && list.releases.length === 0 && <p role="status" className="px-4 py-2 text-pane-meta text-slate-500">Loading releases…</p>}
      {list.status === "ready" && list.releases.length === 0 && <p role="status" className="px-4 py-2 text-pane-meta text-slate-500">No releases yet.</p>}
      {list.releases.length > 0 && <ul aria-label="Released versions" className="m-0 list-none px-2 pb-3 max-md:flex max-md:snap-x max-md:snap-mandatory max-md:gap-1.5 max-md:overflow-x-auto max-md:pb-2.5">
        {list.releases.map(release => {
          const current = selectedReleaseId === release.id;
          return <li key={release.id} className="max-md:shrink-0 max-md:basis-[min(240px,78%)] max-md:snap-start">
            <button type="button" aria-current={current ? "true" : undefined} onClick={() => onSelect(release.id)}
              className={`grid w-full grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-0.5 rounded-lg border px-2.5 py-[9px] text-left text-slate-900 focus-visible:outline-2 focus-visible:outline-[var(--entity-500)] ${current
                ? "border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,.05),inset_2px_0_0_var(--entity-600)]"
                : "border-transparent hover:bg-slate-100 max-md:border-slate-200 max-md:bg-white"}`}>
              <span className="row-span-2 min-w-6 pt-px text-pane-body font-bold tabular-nums">v{release.version}</span>
              <span className="truncate text-pane-body font-medium">{releaseTitle(release)}</span>
              <span className="flex items-center gap-1.5 text-pane-caption text-slate-500">{formatReleaseDate(release.created_at)} · rev {release.source_revision}{release.version === latestVersion && LATEST_CHIP}</span>
            </button>
          </li>;
        })}
      </ul>}
    </nav>
    <div className="app-scrollbar min-h-0 overflow-auto px-6 pb-8 pt-[18px] max-sm:px-3.5 max-sm:pb-7 max-sm:pt-3.5">{children}</div>
  </div>;
}

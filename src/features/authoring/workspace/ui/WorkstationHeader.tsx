"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Lock } from "lucide-react";
import type { ReleaseMetadata } from "../../releases/types";
import type { ReleaseListState } from "../../releases/ui/useResourceReleases";

/** One workstation tab. The tab with id "releases" shows the release count. */
export type WorkstationViewOption<View extends string> = { id: View; label: string };

// Layout, size and color sets are mutually exclusive so no two utilities compete
// for the same property; Tailwind's generated rule order, not class order, wins.
const WORKSTATION_BUTTON_LAYOUT =
  "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] border font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)] disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:h-[15px] [&_svg]:w-[15px] [&_svg]:shrink-0";
const WORKSTATION_BUTTON_SIZE = "h-[30px] px-3 text-pane-body";
const WORKSTATION_BUTTON_SMALL_SIZE = "h-7 px-2.5 text-pane-meta";
const WORKSTATION_SECONDARY_COLORS =
  "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:hover:border-slate-200 disabled:hover:bg-white disabled:hover:text-slate-700";
const WORKSTATION_PRIMARY_COLORS =
  "border-[var(--entity-600)] bg-[var(--entity-600)] text-white hover:border-[var(--entity-700)] hover:bg-[var(--entity-700)] disabled:hover:border-[var(--entity-600)] disabled:hover:bg-[var(--entity-600)]";
const WORKSTATION_GHOST_COLORS =
  "border-transparent bg-transparent text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:hover:bg-transparent disabled:hover:text-slate-500";

export const WORKSTATION_BUTTON_CLASS =
  `${WORKSTATION_BUTTON_LAYOUT} ${WORKSTATION_BUTTON_SIZE} ${WORKSTATION_SECONDARY_COLORS}`;
export const WORKSTATION_SMALL_BUTTON_CLASS =
  `${WORKSTATION_BUTTON_LAYOUT} ${WORKSTATION_BUTTON_SMALL_SIZE} ${WORKSTATION_SECONDARY_COLORS}`;
export const WORKSTATION_PRIMARY_BUTTON_CLASS =
  `${WORKSTATION_BUTTON_LAYOUT} ${WORKSTATION_BUTTON_SIZE} ${WORKSTATION_PRIMARY_COLORS}`;
export const WORKSTATION_GHOST_BUTTON_CLASS =
  `${WORKSTATION_BUTTON_LAYOUT} ${WORKSTATION_BUTTON_SIZE} ${WORKSTATION_GHOST_COLORS}`;
export const WORKSTATION_GHOST_SMALL_BUTTON_CLASS =
  `${WORKSTATION_BUTTON_LAYOUT} ${WORKSTATION_BUTTON_SMALL_SIZE} ${WORKSTATION_GHOST_COLORS}`;

export type VersionContext = { kind: "working" } | { kind: "release"; id: string; version?: number };

export function formatReleaseDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function VersionSwitcher({ context, list, workingDetail, testId, onSelect, onRetry }: {
  context: VersionContext; list: ReleaseListState; workingDetail: string; testId: string;
  onSelect: (releaseId: string | null) => void; onRetry: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const latestVersion = list.releases.reduce((latest, release) => Math.max(latest, release.version), 0);
  const isRelease = context.kind === "release";

  useEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    (menu?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')
      ?? menu?.querySelector<HTMLElement>('[role^="menuitem"]'))?.focus();
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);

  const closeMenu = (restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) buttonRef.current?.focus();
  };
  const choose = (releaseId: string | null) => {
    onSelect(releaseId);
    closeMenu(true);
  };
  const onMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? []);
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next: HTMLElement | undefined;
    if (event.key === "ArrowDown") next = items[(index + 1) % items.length];
    else if (event.key === "ArrowUp") next = items[(index - 1 + items.length) % items.length];
    else if (event.key === "Home") next = items[0];
    else if (event.key === "End") next = items[items.length - 1];
    else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeMenu(true); return; }
    else if (event.key === "Tab") { setOpen(false); return; }
    if (next) { event.preventDefault(); next.focus(); }
  };

  const itemClass = "grid w-full grid-cols-[16px_1fr_auto] items-center gap-2 rounded-md px-2 py-[7px] text-left text-pane-body text-slate-900 outline-none hover:bg-slate-100 focus-visible:bg-slate-100 [&_svg]:h-3.5 [&_svg]:w-3.5";
  const releaseLabel = (release: ReleaseMetadata) => release.changelog.trim().split("\n")[0] || `Saved revision ${release.source_revision}`;

  return <div ref={rootRef} className="relative max-sm:static">
    <button ref={buttonRef} type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
      aria-label={isRelease ? `Version: ${context.version ? `v${context.version}` : "release"}, read-only` : "Version: working copy"}
      data-testid={testId}
      onClick={() => setOpen(value => !value)}
      onKeyDown={event => {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setOpen(true); }
      }}
      className={`inline-flex h-[26px] shrink-0 items-center gap-[5px] whitespace-nowrap rounded-md border border-slate-200 pl-2 pr-[7px] text-pane-meta font-semibold text-slate-700 hover:border-slate-300 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)] [&_svg]:h-[13px] [&_svg]:w-[13px] ${isRelease ? "bg-slate-100" : "bg-slate-50"}`}>
      {isRelease
        ? <><Lock aria-hidden="true" />{context.version ? `v${context.version}` : "Release"}</>
        : <><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[var(--entity-500)]" /><span>Working<span className="max-sm:hidden"> copy</span></span></>}
      <ChevronDown aria-hidden="true" className="text-slate-400" />
    </button>
    {open && <div ref={menuRef} id={menuId} role="menu" aria-label="Version" onKeyDown={onMenuKeyDown}
      className="app-scrollbar absolute left-0 top-[calc(100%+6px)] z-30 max-h-[min(28rem,60dvh)] w-[310px] overflow-y-auto overscroll-contain rounded-[10px] border border-slate-200 bg-white p-[5px] shadow-[0_12px_32px_-12px_rgba(15,23,42,.28),0_2px_6px_rgba(15,23,42,.06)] max-sm:left-2 max-sm:top-11 max-sm:w-[min(310px,calc(100%-16px))]">
      <button type="button" role="menuitemradio" aria-checked={!isRelease} tabIndex={-1} className={itemClass} onClick={() => choose(null)}>
        <span className="text-[var(--entity-600)]">{!isRelease && <Check aria-hidden="true" />}</span>
        <span>Working copy<small className="block text-pane-caption text-slate-500">{workingDetail}</small></span><span />
      </button>
      <hr className="my-1 border-slate-100" />
      <div role="group" aria-label="Releases, read-only">
        <div role="presentation" className="px-2 pb-1 pt-1.5 text-pane-caption font-semibold uppercase tracking-[.04em] text-slate-400">Releases · read-only</div>
        {list.releases.map(release => {
          const checked = isRelease && context.id === release.id;
          return <button key={release.id} type="button" role="menuitemradio" aria-checked={checked} tabIndex={-1} className={itemClass} onClick={() => choose(release.id)}>
            <span className="text-[var(--entity-600)]">{checked && <Check aria-hidden="true" />}</span>
            <span className="min-w-0"><span className="block truncate">v{release.version} · {releaseLabel(release)}</span>
              <small className="block text-pane-caption text-slate-500">{formatReleaseDate(release.created_at)} · saved rev {release.source_revision}</small></span>
            {release.version === latestVersion
              ? <span className="inline-flex h-5 items-center rounded-full border border-emerald-200 bg-emerald-50 px-[7px] text-pane-caption font-semibold text-emerald-700">Latest</span>
              : <span />}
          </button>;
        })}
        {list.status === "loading" && <p role="presentation" className="px-2 py-1.5 text-pane-meta text-slate-500">Loading releases…</p>}
        {list.status === "ready" && list.releases.length === 0 && <p role="presentation" className="px-2 py-1.5 text-pane-meta text-slate-500">No releases yet.</p>}
        {list.status === "error" && <>
          <p role="presentation" className="px-2 py-1.5 text-pane-meta text-red-700">{list.message}</p>
          <button type="button" role="menuitem" tabIndex={-1} className={itemClass} onClick={() => { onRetry(); }}>
            <span /><span>Retry loading releases</span><span />
          </button>
        </>}
      </div>
    </div>}
  </div>;
}

/**
 * Compact editor header shared by the Skill and Agent workstations: identity,
 * version switcher, view tabs, save state, and contextual actions.
 */
export function WorkstationHeader<View extends string>({
  name, untitledLabel, description, icon, leading, views, viewsLabel, testIdPrefix, view, onViewChange, tabId, panelId,
  releaseCount, context, list, workingDetail, onSelectVersion, onRetryReleases, status, actions,
}: {
  name: string; untitledLabel: string; description: string; icon: React.ReactNode; leading?: React.ReactNode;
  views: Array<WorkstationViewOption<View>>; viewsLabel: string; testIdPrefix: string;
  view: View; onViewChange: (view: View) => void;
  tabId: (view: View) => string; panelId: (view: View) => string;
  releaseCount: number | null; context: VersionContext | null; list: ReleaseListState; workingDetail: string;
  onSelectVersion: (releaseId: string | null) => void; onRetryReleases: () => void;
  status: React.ReactNode; actions: React.ReactNode;
}) {
  const tabRefs = useRef<Partial<Record<View, HTMLButtonElement | null>>>({});
  const selectTab = (next: View) => {
    onViewChange(next);
    tabRefs.current[next]?.focus();
  };
  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, current: View) => {
    const index = views.findIndex(item => item.id === current);
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (index + 1) % views.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + views.length) % views.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = views.length - 1;
    if (next === null) return;
    event.preventDefault();
    selectTab(views[next].id);
  };

  return <header data-testid={`${testIdPrefix}-toolbar`}
    className="relative flex h-[50px] shrink-0 items-stretch gap-x-3.5 border-b border-slate-200 bg-white pl-3.5 pr-2.5 max-lg:h-auto max-lg:flex-wrap max-lg:pl-3">
    <div className="flex min-w-0 flex-[0_1_auto] items-center gap-2 max-lg:h-12 max-lg:flex-1">
      {leading}
      <span aria-hidden="true" className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-[7px] border border-[var(--entity-100)] bg-[var(--entity-50)] text-[var(--entity-600)] max-sm:hidden [&_svg]:h-[15px] [&_svg]:w-[15px]">
        {icon}
      </span>
      <div className="flex min-w-0 items-baseline gap-1.5 text-pane-section">
        <h1 title={description || undefined} className="truncate text-pane-section font-[650] text-slate-900">{name || untitledLabel}</h1>
      </div>
      {context && <VersionSwitcher context={context} list={list} workingDetail={workingDetail} testId={`${testIdPrefix}-version`} onSelect={onSelectVersion} onRetry={onRetryReleases} />}
    </div>
    <span aria-hidden="true" className="my-[13px] w-px shrink-0 bg-slate-200 max-lg:hidden" />
    <div role="tablist" aria-label={viewsLabel} className="flex gap-0.5 self-stretch max-lg:order-3 max-lg:-mx-1 max-lg:h-[38px] max-lg:basis-full max-lg:border-t max-lg:border-slate-100">
      {views.map(item => {
        const selected = view === item.id;
        return <button key={item.id} ref={element => { tabRefs.current[item.id] = element; }} type="button" role="tab"
          id={tabId(item.id)} aria-controls={panelId(item.id)} aria-selected={selected} tabIndex={selected ? 0 : -1}
          onClick={() => onViewChange(item.id)} onKeyDown={event => onTabKeyDown(event, item.id)}
          className={`relative isolate inline-flex items-center gap-1.5 whitespace-nowrap rounded-t-md px-[9px] text-pane-body outline-none before:absolute before:inset-x-px before:inset-y-2.5 before:-z-10 before:rounded-md hover:text-slate-900 hover:before:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-[var(--entity-500)] ${selected
            ? "font-semibold text-slate-900 after:absolute after:inset-x-1.5 after:-bottom-px after:h-0.5 after:rounded-t-sm after:bg-[var(--entity-600)]"
            : "font-medium text-slate-500"}`}>
          {/* An invisible semibold copy reserves the selected width so switching tabs never shifts the strip. */}
          <span className="inline-grid justify-items-center">
            <span className="col-start-1 row-start-1">{item.label}</span>
            <span aria-hidden="true" className="invisible col-start-1 row-start-1 font-semibold">{item.label}</span>
          </span>
          {item.id === "releases" && releaseCount !== null && <span aria-hidden="true" className="rounded-full bg-slate-100 px-1.5 text-pane-caption font-semibold leading-[17px] text-slate-500">{releaseCount}</span>}
        </button>;
      })}
    </div>
    <div className="ml-auto flex shrink-0 items-center gap-1.5 max-lg:h-12">
      {status}
      {actions}
    </div>
  </header>;
}

export type SaveStateTone = "dirty" | "saved" | "saving" | "neutral" | "locked";

export function WorkstationSaveState({ tone, label, testId }: { tone: SaveStateTone; label: string; testId: string }) {
  const dot = tone === "dirty" ? "bg-amber-500 shadow-[0_0_0_3px_#fef3c7]" : tone === "saved" ? "bg-emerald-500" : "bg-slate-400";
  return <span role="status" title={label} data-testid={testId}
    className={`mr-1 inline-flex items-center gap-1.5 whitespace-nowrap text-pane-meta ${tone === "dirty" ? "text-amber-800" : tone === "locked" ? "text-slate-700" : "text-slate-500"}`}>
    {tone === "locked" ? <Lock aria-hidden="true" className="h-[13px] w-[13px]" />
      : tone === "saving" ? <span aria-hidden="true" className="h-[13px] w-[13px] animate-spin rounded-full border-2 border-slate-300 border-t-slate-600" />
        : <span aria-hidden="true" className={`h-[7px] w-[7px] shrink-0 rounded-full ${dot}`} />}
    <span className="max-sm:sr-only">{label}</span>
  </span>;
}

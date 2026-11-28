"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronRight, Loader2, Plus } from "lucide-react";
import { formatReleaseDate, WORKSTATION_PRIMARY_BUTTON_CLASS, WORKSTATION_SMALL_BUTTON_CLASS } from "@/src/features/authoring/workspace/ui/WorkstationHeader";
import { WORKSPACE_ENTITY_THEME, type WorkspaceEntityThemeKey } from "@/src/features/authoring/workspace/ui/workspaceEntityTheme";
import { STATUS_CHIP_CLASS } from "@/src/features/authoring/releases/ui/ReleaseWorkbench";

// Shared frame for the project catalogs (Apps, Skills, Agents, MCP servers): the
// workstation's compact header over a flat, full-width list of row links.

export const CATALOG_PRIMARY_BUTTON_CLASS = WORKSTATION_PRIMARY_BUTTON_CLASS;
export const CATALOG_ICON_TILE_CLASS = "grid shrink-0 place-items-center rounded-[7px] border border-[var(--entity-100)] bg-[var(--entity-50)] text-[var(--entity-600)]";
const RELATIVE_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]];

export const pluralize = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** "2 days ago" for the last month, then the calendar date. */
export function formatUpdatedLabel(value: string, now: number) {
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return value;
  const seconds = Math.round((time - now) / 1000);
  if (Math.abs(seconds) >= 30 * 86400) return formatReleaseDate(value);
  const unit = RELATIVE_UNITS.find(([, size]) => Math.abs(seconds) >= size);
  return unit ? new Intl.RelativeTimeFormat(undefined, { numeric: "auto" }).format(Math.round(seconds / unit[1]), unit[0]) : "just now";
}

/** Bordered full-height surface that supplies an entity theme's --entity-* colors. */
export function WorkspaceFrame({ theme, children, testId }: { theme: WorkspaceEntityThemeKey; children: ReactNode; testId?: string }) {
  return <div data-testid={testId} style={WORKSPACE_ENTITY_THEME[theme].style} className="relative flex h-full min-h-0 w-full overflow-hidden bg-transparent">
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden border border-slate-200 bg-white">{children}</div>
  </div>;
}

export function ResourceCatalogFrame({ theme, icon, title, count, action, toolbar, children, testId }: {
  /** Entity theme supplying the --entity-* colors. */
  theme: WorkspaceEntityThemeKey; icon: ReactNode; title: string;
  /** Shown beside the title once the list has loaded. */
  count?: number; action: ReactNode; toolbar?: ReactNode; children: ReactNode; testId?: string;
}) {
  return <WorkspaceFrame theme={theme} testId={testId}>
    <header className="flex h-[50px] shrink-0 items-center gap-2 border-b border-slate-200 bg-white pl-3.5 pr-2.5 max-lg:pl-3">
      <span aria-hidden="true" className={`${CATALOG_ICON_TILE_CLASS} h-[26px] w-[26px] max-sm:hidden [&_svg]:h-[15px] [&_svg]:w-[15px]`}>{icon}</span>
      <h1 className="truncate text-pane-section font-[650] text-slate-900">{title}</h1>
      {count !== undefined && <span aria-hidden="true" className="rounded-full bg-slate-100 px-1.5 text-pane-caption font-semibold leading-[17px] text-slate-500">{count}</span>}
      <div className="ml-auto flex shrink-0 items-center gap-2">{action}</div>
    </header>
    {toolbar}
    <div className="app-scrollbar min-h-0 flex-1 overflow-y-auto bg-white">{children}</div>
  </WorkspaceFrame>;
}

export function CatalogLoading({ label }: { label: string }) {
  return <p role="status" className="flex items-center justify-center gap-2 py-10 text-pane-body font-medium text-slate-500">
    <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-[var(--entity-500)]" />{label}
  </p>;
}

/** A catalog's loading state, shown by the route while the catalog page itself loads. */
export function ResourceCatalogLoading({ theme, icon, title, actionLabel, label }: {
  theme: WorkspaceEntityThemeKey; icon: ReactNode; title: string; actionLabel?: string; label: string;
}) {
  return <ResourceCatalogFrame theme={theme} icon={icon} title={title}
    action={actionLabel ? <button type="button" className={CATALOG_PRIMARY_BUTTON_CLASS} disabled><Plus aria-hidden="true" />{actionLabel}</button> : null}>
    <CatalogLoading label={label} />
  </ResourceCatalogFrame>;
}

export function CatalogError({ message, alertLabel, retryLabel, onRetry }: {
  message: string; alertLabel?: string; retryLabel: string; onRetry: () => void;
}) {
  return <div className="m-3.5 rounded-[10px] border border-red-200 bg-red-50 p-4">
    <p role="alert" aria-label={alertLabel} className="text-pane-body text-red-800">{message}</p>
    <button type="button" className={`${WORKSTATION_SMALL_BUTTON_CLASS} mt-3`} onClick={onRetry}>{retryLabel}</button>
  </div>;
}

export function CatalogEmpty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return <div role="status" className="m-3.5 flex flex-col items-center gap-1.5 rounded-[10px] border border-dashed border-slate-300 px-6 py-12 text-center">
    {icon && <span aria-hidden="true" className={`${CATALOG_ICON_TILE_CLASS} mb-1.5 h-8 w-8 [&_svg]:h-4 [&_svg]:w-4`}>{icon}</span>}
    <p className="text-pane-section font-[650] text-slate-900">{title}</p>
    {children}
  </div>;
}

export function CatalogEmptyDescription({ children }: { children: ReactNode }) {
  return <p className="max-w-md text-pane-meta leading-normal text-slate-500">{children}</p>;
}

/** Search and tag filters matched nothing. */
export function CatalogNoMatches({ resourceLabel, onClear }: { resourceLabel: string; onClear: () => void }) {
  return <CatalogEmpty title={`No ${resourceLabel} match your search and tag filters.`}>
    <button type="button" className={`${WORKSTATION_SMALL_BUTTON_CLASS} mt-1.5`} onClick={onClear}>Show all {resourceLabel}</button>
  </CatalogEmpty>;
}

export function ResourceCatalogList({ label, children }: { label: string; children: ReactNode }) {
  return <ul aria-label={label} className="m-0 list-none divide-y divide-slate-100 border-b border-slate-100 p-0">{children}</ul>;
}

/** Pill beside a resource name; `className` supplies its border, background and text colors. */
export function CatalogStatusChip({ className, children }: { className: string; children: ReactNode }) {
  return <span className={`${STATUS_CHIP_CLASS} shrink-0 ${className}`}>{children}</span>;
}

/** Release state beside a resource name: latest version, unreleased edits, or "Not released". */
export function ReleaseStatusBadge({ latestVersion, hasUnreleasedChanges }: { latestVersion: number | null; hasUnreleasedChanges: boolean }) {
  if (latestVersion === null) return <CatalogStatusChip className="border-slate-200 bg-slate-50 text-slate-500">Not released</CatalogStatusChip>;
  return <span className="inline-flex shrink-0 items-center gap-2 text-pane-meta">
    <CatalogStatusChip className="border-emerald-200 bg-emerald-50 text-emerald-700"><span className="sr-only">Latest release </span>v{latestVersion}</CatalogStatusChip>
    {hasUnreleasedChanges && <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-amber-800">
      <span aria-hidden="true" className="h-[7px] w-[7px] shrink-0 rounded-full bg-amber-500 shadow-[0_0_0_3px_#fef3c7]" />Unreleased changes
    </span>}
  </span>;
}

/** One fixed-width detail column at the end of a catalog row. */
export function CatalogDetail({ icon, className = "", title, children }: { icon?: ReactNode; className?: string; title?: string; children: ReactNode }) {
  return <span title={title} className={`inline-flex min-w-0 items-center gap-1 whitespace-nowrap lg:justify-end [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0 [&_svg]:text-slate-400 ${className}`}>{icon}{children}</span>;
}

export function CatalogUpdatedAt({ value, now }: { value: string; now: number }) {
  return <time dateTime={value} title={new Date(value).toLocaleString()} className="whitespace-nowrap lg:w-[10rem] lg:text-right">Updated {formatUpdatedLabel(value, now)}</time>;
}

/**
 * A catalog row: one link, named by the resource name and described by its
 * status, description, tags and details, so a click anywhere opens the resource.
 * An optional action (such as delete) sits beside the link, outside it.
 */
export function ResourceCatalogRow({ id, href, icon, iconTheme, name, label, status, description, tags, details, action, testId, dataAttributes, linkTestId }: {
  id: string; href: string; icon: ReactNode; name: string;
  /** Colors the icon tile with another entity's theme, e.g. a Skill row listed on the Playground. */
  iconTheme?: WorkspaceEntityThemeKey;
  /** Overrides the link's accessible name, which defaults to `name`. */
  label?: string; status?: ReactNode; description?: ReactNode;
  tags?: string[]; details?: ReactNode; action?: ReactNode; testId?: string; linkTestId?: string;
  dataAttributes?: Record<`data-${string}`, string>;
}) {
  const ids = { name: `${id}-name`, status: `${id}-status`, description: `${id}-description`, tags: `${id}-tags`, detail: `${id}-detail` };
  const describedBy = [status ? ids.status : "", description ? ids.description : "", tags?.length ? ids.tags : "", details ? ids.detail : ""].filter(Boolean).join(" ");
  return <li data-testid={testId} {...dataAttributes} className="group flex min-w-0 items-center transition-colors hover:bg-slate-50 max-lg:items-start">
    <Link href={href} data-testid={linkTestId} aria-label={label} aria-labelledby={label ? undefined : ids.name} aria-describedby={describedBy || undefined}
      className="flex min-h-[54px] min-w-0 flex-1 items-center gap-3 py-2 pl-3.5 pr-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--entity-500)] max-lg:items-start max-lg:pl-3">
      <span aria-hidden="true" style={iconTheme ? WORKSPACE_ENTITY_THEME[iconTheme].style : undefined} className={`${CATALOG_ICON_TILE_CLASS} h-7 w-7 max-lg:mt-0.5 [&_svg]:h-[15px] [&_svg]:w-[15px]`}>{icon}</span>
      <span className="flex min-w-0 flex-1 items-center gap-6 max-lg:flex-col max-lg:items-stretch max-lg:gap-1">
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span id={ids.name} className="truncate text-pane-body font-[650] leading-5 text-slate-900">{name}</span>
            {status && <span id={ids.status} className="inline-flex shrink-0">{status}</span>}
          </span>
          {(description || !!tags?.length) && <span className="flex min-w-0 items-center gap-2">
            {description && <span id={ids.description} className="block min-w-0 truncate text-pane-meta leading-[18px] text-slate-500">{description}</span>}
            {!!tags?.length && <ul id={ids.tags} aria-label="Tags" className="m-0 flex shrink-0 list-none items-center gap-1 p-0">
              {tags.map(tag => <li key={tag} className="inline-flex h-[18px] items-center rounded-[5px] border border-slate-200 bg-slate-50 px-1.5 text-pane-caption font-medium text-slate-600">{tag}</li>)}
            </ul>}
          </span>}
        </span>
        {details && <span id={ids.detail} className="flex shrink-0 items-center gap-5 text-pane-meta text-slate-500 max-lg:flex-wrap max-lg:gap-x-4 max-lg:gap-y-1">{details}</span>}
      </span>
      <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-300 transition-[color,transform] group-hover:translate-x-0.5 group-hover:text-slate-500 max-lg:mt-1.5" />
    </Link>
    {action && <span className="flex shrink-0 items-center self-stretch border-l border-slate-100 px-1.5 max-lg:self-auto max-lg:border-l-0 max-lg:pt-2.5">{action}</span>}
  </li>;
}

/** Icon-only row action, e.g. delete, kept outside the row link. */
export const CATALOG_ROW_ACTION_CLASS = "grid h-7 w-7 shrink-0 place-items-center rounded-[7px] text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)] disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:h-[15px] [&_svg]:w-[15px]";

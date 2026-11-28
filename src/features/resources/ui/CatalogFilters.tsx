"use client";

import { useId } from "react";
import { useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { CONFIG_LABEL_CLASS, configControlClass } from "@/src/features/authoring/workspace/ui/SettingsForm";
import { WORKSTATION_BUTTON_CLASS } from "@/src/features/authoring/workspace/ui/WorkstationHeader";

export function useCatalogFilters() {
  const searchParams = useSearchParams();
  const query = searchParams.get("q") || "";
  const tag = (searchParams.get("tag") || "").trim().toLowerCase();
  const update = (nextQuery: string | undefined, nextTag: string | undefined) => {
    const url = new URL(window.location.href);
    // Preserve the latest URL values when input events arrive before React
    // has rendered the preceding history update.
    if (nextQuery !== undefined) {
      if (nextQuery) url.searchParams.set("q", nextQuery); else url.searchParams.delete("q");
    }
    if (nextTag !== undefined) {
      if (nextTag) url.searchParams.set("tag", nextTag); else url.searchParams.delete("tag");
    }
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  };
  return { query, tag, setQuery: (value: string) => update(value, undefined), setTag: (value: string) => update(undefined, value), clear: () => update("", "") };
}

/** Bar under a catalog header holding compact filter fields. */
export const CATALOG_TOOLBAR_CLASS = "flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-slate-50/60 px-3.5 py-2 max-lg:px-3";
export const CATALOG_TOOLBAR_FIELD_CLASS = "h-[30px] rounded-[7px] border border-slate-300 bg-white text-pane-body text-slate-900 transition-[border-color,box-shadow] hover:border-slate-400 focus:border-slate-500 focus:outline-none focus:ring-3 focus:ring-slate-200";

export function CatalogFilters({ resourceLabel, searchLabel, query, tag, tags, onQueryChange, onTagChange, onClear, appearance = "default" }: {
  resourceLabel: string; searchLabel?: string; query: string; tag: string; tags: string[];
  onQueryChange: (value: string) => void; onTagChange: (value: string) => void; onClear: () => void;
  /** "toolbar" renders a compact bar under a catalog header with visually hidden labels. */
  appearance?: "default" | "toolbar";
}) {
  const id = useId();
  const tagOptions = <>
    <option value="">All tags</option>
    {tag && !tags.includes(tag) && <option value={tag}>{tag} (unavailable)</option>}
    {tags.map(value => <option key={value} value={value}>{value}</option>)}
  </>;
  if (appearance === "toolbar") {
    return <div className={CATALOG_TOOLBAR_CLASS}>
      <label htmlFor={`${id}-search`} className="sr-only">{searchLabel || `Search ${resourceLabel}`}</label>
      <div className="relative min-w-48 max-w-sm flex-1">
        <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <input id={`${id}-search`} type="search" value={query} onChange={event => onQueryChange(event.target.value)}
          placeholder="Search names, descriptions, or tags" className={`${CATALOG_TOOLBAR_FIELD_CLASS} w-full pl-8 pr-2.5 placeholder:text-slate-400`} />
      </div>
      <label htmlFor={`${id}-tag`} className="sr-only">Filter {resourceLabel} by tag</label>
      <select id={`${id}-tag`} className={`${CATALOG_TOOLBAR_FIELD_CLASS} min-w-36 px-2`} value={tag} onChange={event => onTagChange(event.target.value)}>
        {tagOptions}
      </select>
      {(query || tag) && <button type="button" onClick={onClear}
        className="h-[30px] rounded-[7px] px-2.5 text-pane-meta font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)]">
        Clear filters
      </button>}
    </div>;
  }
  return <div className="flex flex-wrap items-end gap-2">
    <div className="min-w-48 flex-1">
      <label htmlFor={`${id}-search`} className={CONFIG_LABEL_CLASS}>{searchLabel || `Search ${resourceLabel}`}</label>
      <div className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <input id={`${id}-search`} type="search" value={query} onChange={event => onQueryChange(event.target.value)}
          placeholder="Search names, descriptions, or tags" className={`${configControlClass()} pl-8`} />
      </div>
    </div>
    <div className="min-w-40">
      <label htmlFor={`${id}-tag`} className={CONFIG_LABEL_CLASS}>Filter {resourceLabel} by tag</label>
      <select id={`${id}-tag`} className={configControlClass()} value={tag} onChange={event => onTagChange(event.target.value)}>
        {tagOptions}
      </select>
    </div>
    {(query || tag) && <button type="button" className={`${WORKSTATION_BUTTON_CLASS} h-[34px]`} onClick={onClear}>Clear filters</button>}
  </div>;
}

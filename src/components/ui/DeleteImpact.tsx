"use client";

import type { ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

type DeleteImpactItem = { key: string; label: string; count: number };

/** Red summary of what a delete removes or is blocked by, with expandable per-group details. */
export function DeleteImpact<Item extends DeleteImpactItem>({
  summary, items, emptyMessage, showDetails, onToggleDetails, toggleTestId, renderDetails,
}: {
  summary: ReactNode; items: Item[]; emptyMessage: ReactNode;
  showDetails: boolean; onToggleDetails: () => void; toggleTestId: string;
  renderDetails: (item: Item) => ReactNode;
}) {
  return <div className="rounded-[10px] border border-red-200 bg-red-50/60 p-3.5">
    <p className="text-pane-caption font-semibold uppercase tracking-[.04em] text-red-700">Delete impact</p>
    <p className="mt-1 text-pane-section font-[650] text-slate-900">{summary}</p>
    {items.length > 0 ? (
      <ul className={`m-0 mt-3 grid list-none gap-2 p-0 ${showDetails ? "" : "sm:grid-cols-2"}`}>
        {items.map(item => <li key={item.key} className="rounded-[8px] border border-red-100 bg-white px-3 py-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-slate-600">{item.label}</span>
            <span className="font-semibold tabular-nums text-red-700">{item.count}</span>
          </div>
          {renderDetails(item)}
        </li>)}
      </ul>
    ) : (
      <p className="mt-2 text-slate-600">{emptyMessage}</p>
    )}
    {items.length > 0 ? (
      <button data-testid={toggleTestId} type="button" onClick={onToggleDetails} aria-expanded={showDetails}
        className="mt-3 inline-flex h-7 items-center gap-1.5 rounded-[7px] border border-red-200 bg-white px-2.5 text-pane-meta font-semibold text-red-700 transition-colors hover:border-red-300 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 [&_svg]:h-3.5 [&_svg]:w-3.5">
        {showDetails ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
        {showDetails ? "Hide exact entities" : "Show exact entities"}
      </button>
    ) : null}
  </div>;
}

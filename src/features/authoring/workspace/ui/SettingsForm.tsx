"use client";

import React from "react";

export function ConfigSection({ title, help, children }: { title: string; help: string; children: React.ReactNode }) {
  const headingId = React.useId();
  return <section aria-labelledby={headingId}
    className="grid gap-x-8 gap-y-3 border-t border-slate-100 py-6 first:border-t-0 first:pt-1 lg:grid-cols-[208px_minmax(0,1fr)]">
    <div className="lg:pt-0.5">
      <h3 id={headingId} className="text-pane-section font-[650] text-slate-900">{title}</h3>
      <p className="mt-1 max-w-prose text-pane-meta leading-normal text-slate-500">{help}</p>
    </div>
    <div className="grid min-w-0 gap-4">{children}</div>
  </section>;
}

/** Page frame shared by the working and frozen Configuration views. */
export const CONFIG_PAGE_CLASS = "mx-auto w-full max-w-[880px] px-6 pb-12 pt-5 max-sm:px-3.5 max-sm:pb-8 max-sm:pt-3";

// Layout, height, type and color sets never set the same property, so composition is order-independent.
const CONFIG_CONTROL_LAYOUT = "block w-full min-w-0 rounded-[7px] border px-2.5 transition-[border-color,box-shadow] focus:outline-none";
const CONFIG_EDITABLE_COLORS = "border-slate-300 bg-white text-slate-900 placeholder:text-slate-400 hover:border-slate-400 focus:border-slate-500 focus:ring-3 focus:ring-slate-200 aria-[invalid=true]:border-red-400";
const CONFIG_READ_ONLY_COLORS = "cursor-default border-slate-200 bg-slate-50 text-slate-700 placeholder:text-slate-400 focus:border-slate-300 focus:ring-3 focus:ring-slate-100";

/** Field control styling shared by working and frozen Configuration. */
export function configControlClass({ multiline = false, readOnly = false, mono = false, inlineAction = false } = {}) {
  return [
    CONFIG_CONTROL_LAYOUT,
    multiline ? `pt-2 ${inlineAction ? "pb-10" : "pb-2"} leading-normal` : "h-[34px]",
    mono ? "font-mono text-pane-meta" : "text-pane-body",
    readOnly ? CONFIG_READ_ONLY_COLORS : CONFIG_EDITABLE_COLORS,
  ].join(" ");
}

/** Grows a textarea to fit its content; its `rows` attribute sets the minimum height. */
export function resizeTextareaToContent(textarea: HTMLTextAreaElement) {
  textarea.style.height = "auto";
  const borderHeight = textarea.offsetHeight - textarea.clientHeight;
  textarea.style.height = `${textarea.scrollHeight + borderHeight}px`;
}

export const CONFIG_LABEL_CLASS = "mb-[5px] block text-pane-meta font-semibold text-slate-700";
export const CONFIG_LABEL_HINT_CLASS = "font-normal text-slate-400";
export const CONFIG_HELP_CLASS = "mt-1.5 text-pane-meta leading-normal text-slate-500";

/** Readable form of a retention value in seconds, e.g. 5400 → "90 minutes". */
export function formatDuration(seconds: number) {
  const units: Array<[number, string]> = [[86400, "day"], [3600, "hour"], [60, "minute"]];
  const [size, unit] = units.find(([unitSize]) => seconds % unitSize === 0) ?? [1, "second"];
  const count = seconds / size;
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

export function durationHint(value: unknown) {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? formatDuration(value) : null;
}

export const CONFIG_CHIP_CLASS = "inline-flex h-[22px] max-w-full items-center gap-1 rounded-[5px] border border-slate-200 bg-slate-50 px-1.5 text-pane-meta font-medium text-slate-700";

export function ReadOnlyField({ label, hint, value, help, mono = false }: { label: string; hint?: string; value: string; help?: string | null; mono?: boolean }) {
  const id = React.useId();
  return <div className="min-w-0">
    <label htmlFor={id} className={CONFIG_LABEL_CLASS}>{label}{hint && <span className={CONFIG_LABEL_HINT_CLASS}> {hint}</span>}</label>
    <input id={id} readOnly value={value} aria-describedby={help ? `${id}-help` : undefined}
      className={configControlClass({ readOnly: true, mono })} />
    {help && <p id={`${id}-help`} className={CONFIG_HELP_CLASS}>{help}</p>}
  </div>;
}

/** Shows a stored value as-is, or "Not set" when empty. */
export function rawValue(value: unknown) {
  return value === undefined || value === null || value === "" ? "Not set" : String(value);
}

/** Disclosure styling for a raw JSON snapshot inside a frozen Configuration view. */
export const SNAPSHOT_SUMMARY_CLASS = "flex h-9 cursor-pointer list-none items-center gap-2 rounded-[6px] px-2.5 text-pane-body font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)] [&::-webkit-details-marker]:hidden";
export const SNAPSHOT_PRE_CLASS = "app-scrollbar max-h-96 overflow-auto border-t border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-pane-meta leading-relaxed text-slate-700";

"use client";
import type { ReactNode } from "react";
import { Check, Copy, KeyRound, X } from "lucide-react";
import { WORKSTATION_GHOST_SMALL_BUTTON_CLASS, WORKSTATION_SMALL_BUTTON_CLASS } from "@/src/features/authoring/workspace/ui/WorkstationHeader";
import { useCopy } from "./useCopy";

/** Callout for a credential the server returns exactly once. */
export function OneTimeCredential({ title, credential, copyLabel, dismissLabel, onDismiss, children }: {
  title: string; credential: string; copyLabel: string; dismissLabel: string; onDismiss: () => void; children?: ReactNode;
}) {
  const { state: copy, copy: copyCredential } = useCopy();
  return <div role="region" aria-label={title} className="rounded-[10px] border border-amber-200 bg-amber-50/70 p-3.5">
    <div className="flex items-start gap-2.5">
      <span aria-hidden="true" className="mt-px grid h-7 w-7 shrink-0 place-items-center rounded-[7px] border border-amber-200 bg-white text-amber-700"><KeyRound className="h-[15px] w-[15px]" /></span>
      <div className="min-w-0 flex-1">
        <p className="text-pane-section font-[650] text-slate-900">{title}</p>
        <p className="mt-0.5 text-pane-meta text-amber-900">Copy it now. It is shown only once and can’t be recovered.</p>
      </div>
      <button type="button" aria-label={dismissLabel} title={dismissLabel} onClick={onDismiss} className={`${WORKSTATION_GHOST_SMALL_BUTTON_CLASS} -mr-1 -mt-0.5 w-7 px-0`}><X aria-hidden="true" /></button>
    </div>
    <div className="mt-3 flex items-center gap-2 max-sm:flex-col max-sm:items-stretch">
      <code className="min-w-0 flex-1 select-all break-all rounded-[7px] border border-amber-200 bg-white px-2.5 py-[7px] font-mono text-pane-meta text-slate-900">{credential}</code>
      <button type="button" className={WORKSTATION_SMALL_BUTTON_CLASS} onClick={() => copyCredential(credential)}>{copy === "copied" ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}{copyLabel}</button>
    </div>
    <p role="status" className="mt-1.5 text-pane-meta text-amber-900 empty:hidden">{copy === "copied" ? "Copied to clipboard." : copy === "failed" ? "Could not copy. Select and copy the credential above." : ""}</p>
    {children && <div className="mt-3 flex flex-wrap gap-2">{children}</div>}
  </div>;
}

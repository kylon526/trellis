"use client";
import { useId, useRef } from "react";
import { Check, Copy, KeyRound, X } from "lucide-react";
import { AppButton } from "@/src/components/ui/AppButton";
import { ModalPortal } from "@/src/components/ui/ModalPortal";
import {
  DIALOG_BODY_CLASS, DIALOG_CLOSE_BUTTON_CLASS, DIALOG_DESCRIPTION_CLASS, DIALOG_FOOTER_CLASS, DIALOG_HEADER_CLASS,
  DIALOG_OVERLAY_CLASS, DIALOG_PANEL_CLASS, DIALOG_TITLE_CLASS, DIALOG_WARNING_ICON_CLASS,
} from "@/src/components/ui/dialogStyles";
import { useCopy } from "./useCopy";
import { useModalDialog } from "./useModalDialog";

/** Modal for a credential the server returns exactly once. */
export function OneTimeCredentialDialog({ title, credential, copyLabel, dismissLabel, onClose }: {
  title: string; credential: string; copyLabel: string; dismissLabel: string; onClose: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const { state: copy, copy: copyCredential } = useCopy(2000);
  useModalDialog(dialogRef, { onClose });

  return <ModalPortal><div className={`${DIALOG_OVERLAY_CLASS} z-[130]`}>
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId} tabIndex={-1}
      className={`${DIALOG_PANEL_CLASS} max-w-xl focus:outline-none`}>
      <div className={DIALOG_HEADER_CLASS}>
        <span aria-hidden="true" className={DIALOG_WARNING_ICON_CLASS}><KeyRound /></span>
        <div className="min-w-0 flex-1 pt-1">
          <h2 id={titleId} className={DIALOG_TITLE_CLASS}>{title}</h2>
          <p id={descriptionId} className={DIALOG_DESCRIPTION_CLASS}>Copy it now. It is shown only once and can’t be recovered.</p>
        </div>
        <button type="button" className={DIALOG_CLOSE_BUTTON_CLASS} onClick={onClose} aria-label={dismissLabel}><X aria-hidden="true" /></button>
      </div>
      <div className={DIALOG_BODY_CLASS}>
        <div>
          {/* One line: a long credential scrolls sideways rather than wrapping. */}
          <div className="flex h-9 min-w-0 overflow-hidden rounded-[8px] border border-slate-300 bg-slate-50">
            <code className="app-scrollbar flex min-w-0 flex-1 select-all items-center overflow-x-auto whitespace-nowrap px-3 font-mono text-pane-meta text-slate-900">{credential}</code>
            <button type="button" aria-label={copyLabel} onClick={() => copyCredential(credential)}
              className="inline-flex w-[6.5rem] shrink-0 items-center justify-center gap-1.5 border-l border-slate-300 bg-white px-3 text-pane-body font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-slate-500 [&_svg]:h-[15px] [&_svg]:w-[15px]">
              {copy === "copied" ? <><Check aria-hidden="true" className="text-emerald-600" />Copied</> : <><Copy aria-hidden="true" />Copy</>}
            </button>
          </div>
          <p role="status" className={copy === "failed" ? "mt-1.5 text-pane-meta text-red-700" : "sr-only"}>
            {copy === "copied" ? "Copied to clipboard." : copy === "failed" ? "Could not copy. Select the credential and copy it manually." : ""}
          </p>
        </div>
      </div>
      <div className={DIALOG_FOOTER_CLASS}>
        <AppButton tone="solid" onClick={onClose}>Done</AppButton>
      </div>
    </div>
  </div></ModalPortal>;
}

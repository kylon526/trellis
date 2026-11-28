// Workstation styling for modal dialogs. Dialogs render through ModalPortal,
// outside any entity theme, so these use neutral slate, red and amber colors
// instead of the --entity-* variables.

export const DIALOG_OVERLAY_CLASS =
  "fixed inset-0 flex items-center justify-center bg-slate-900/40 p-4 animate-in fade-in duration-150 sm:p-6";
export const DIALOG_PANEL_CLASS =
  "flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden rounded-[12px] border border-slate-200 bg-white shadow-[0_24px_56px_-20px_rgba(15,23,42,.4),0_2px_6px_rgba(15,23,42,.06)] animate-in zoom-in-95 duration-150";
export const DIALOG_HEADER_CLASS = "flex shrink-0 items-start gap-3 px-5 pb-1 pt-5 max-sm:px-4";
export const DIALOG_TITLE_CLASS = "text-pane-section font-[650] leading-snug text-slate-900";
export const DIALOG_DESCRIPTION_CLASS = "mt-1 text-pane-body leading-normal text-slate-600";
export const DIALOG_BODY_CLASS = "app-scrollbar grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-5 py-4 text-pane-body text-slate-700 max-sm:px-4";
export const DIALOG_FOOTER_CLASS =
  "flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3 max-sm:px-4";
export const DIALOG_CLOSE_BUTTON_CLASS =
  "-mr-1.5 -mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[7px] text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500 disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:h-4 [&_svg]:w-4";

const DIALOG_ICON_LAYOUT = "grid h-8 w-8 shrink-0 place-items-center rounded-[8px] border [&_svg]:h-4 [&_svg]:w-4";
export const DIALOG_DANGER_ICON_CLASS = `${DIALOG_ICON_LAYOUT} border-red-200 bg-red-50 text-red-600`;
export const DIALOG_WARNING_ICON_CLASS = `${DIALOG_ICON_LAYOUT} border-amber-200 bg-amber-50 text-amber-600`;

export const DIALOG_LABEL_CLASS = "mb-[5px] block text-pane-meta font-semibold text-slate-700";
export const DIALOG_INPUT_CLASS =
  "block w-full min-w-0 rounded-[7px] border border-slate-300 bg-white px-2.5 text-pane-body text-slate-900 transition-[border-color,box-shadow] placeholder:text-slate-400 hover:border-slate-400 focus:border-slate-500 focus:outline-none focus:ring-3 focus:ring-slate-200";

/** Bordered callout inside a dialog body; `className` supplies its colors. */
export const DIALOG_CALLOUT_CLASS = "rounded-[10px] border px-3.5 py-3 text-pane-body";
export const DIALOG_ERROR_CLASS = `${DIALOG_CALLOUT_CLASS} border-red-200 bg-red-50 text-red-800`;
/** Text-style action inside a dialog body, such as "Refresh references". */
export const DIALOG_TEXT_BUTTON_CLASS =
  "justify-self-start rounded-[5px] text-pane-meta font-semibold text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-slate-900 hover:decoration-slate-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500";

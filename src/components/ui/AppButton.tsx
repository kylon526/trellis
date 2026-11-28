import { forwardRef, type ButtonHTMLAttributes } from "react";

const joinClasses = (...classNames: Array<string | undefined | false>) =>
  classNames.filter(Boolean).join(" ");

type AppButtonTone = "base" | "secondary" | "danger" | "danger-outline" | "solid";

// Workstation button with neutral colors, for dialogs and panels that can sit
// outside an entity theme. Layout and color sets never set the same property.
const LAYOUT_CLASS_NAME =
  "inline-flex h-[30px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] border px-3 text-pane-body font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500 disabled:cursor-not-allowed disabled:opacity-45 [&_svg]:h-[15px] [&_svg]:w-[15px] [&_svg]:shrink-0";

const SECONDARY_CLASS_NAME =
  "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:hover:border-slate-200 disabled:hover:bg-white disabled:hover:text-slate-700";

const TONE_CLASS_NAME: Record<AppButtonTone, string> = {
  base: SECONDARY_CLASS_NAME,
  secondary: SECONDARY_CLASS_NAME,
  danger:
    "border-red-600 bg-red-600 text-white hover:border-red-700 hover:bg-red-700 disabled:hover:border-red-600 disabled:hover:bg-red-600",
  "danger-outline":
    "border-red-200 bg-white text-red-700 hover:border-red-300 hover:bg-red-50 disabled:hover:border-red-200 disabled:hover:bg-white",
  solid:
    "border-slate-900 bg-slate-900 text-white hover:border-slate-800 hover:bg-slate-800 disabled:hover:border-slate-900 disabled:hover:bg-slate-900",
};

export interface AppButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: AppButtonTone;
}

export const AppButton = forwardRef<HTMLButtonElement, AppButtonProps>(
  function AppButton(
    { className, tone = "base", type = "button", ...props },
    ref
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={joinClasses(LAYOUT_CLASS_NAME, TONE_CLASS_NAME[tone], className)}
        {...props}
      />
    );
  }
);

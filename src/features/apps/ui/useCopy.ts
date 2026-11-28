"use client";
import { useEffect, useState } from "react";

/** Clipboard copy state; with `resetMs`, a successful copy returns to idle after that delay. */
export function useCopy(resetMs?: number) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state !== "copied" || !resetMs) return;
    const timer = setTimeout(() => setState("idle"), resetMs);
    return () => clearTimeout(timer);
  }, [state, resetMs]);
  const copy = (value: string) => { void navigator.clipboard.writeText(value).then(() => setState("copied"), () => setState("failed")); };
  return { state, copy };
}

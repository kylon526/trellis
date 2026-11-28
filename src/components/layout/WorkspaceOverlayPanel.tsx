"use client";

import type { ReactNode } from "react";

interface WorkspaceOverlayPanelProps {
  isOpen: boolean;
  children: ReactNode;
  className?: string;
  testId?: string;
  variant?: "drawer" | "editor";
}

export function WorkspaceOverlayPanel({
  isOpen,
  children,
  className = "",
  testId,
  variant = "drawer",
}: WorkspaceOverlayPanelProps) {
  const layoutClass =
    variant === "editor"
      ? "absolute inset-0 rounded-none origin-center"
      : "absolute inset-x-3 bottom-3 top-3 rounded-none origin-right sm:inset-x-auto sm:bottom-4 sm:right-4 sm:top-4 sm:w-[min(380px,calc(100vw-2rem))]";

  return (
    <div
      data-testid={testId}
      inert={!isOpen}
      aria-hidden={!isOpen}
      className={`app-menu-surface ${layoutClass} z-50 flex min-w-0 flex-col overflow-hidden transition-all duration-300 ease-out ${
        isOpen
          ? "pointer-events-auto translate-x-0 scale-100 opacity-100"
          : variant === "editor"
            ? "pointer-events-none translate-y-2 scale-[0.985] opacity-0 [&_*]:pointer-events-none"
            : "pointer-events-none translate-x-8 scale-95 opacity-0 [&_*]:pointer-events-none"
      } ${className}`}
    >
      {children}
    </div>
  );
}

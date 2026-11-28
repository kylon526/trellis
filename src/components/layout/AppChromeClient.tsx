"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { AppChrome, AppChromeSidebarSkeleton } from "./AppChrome";

const subscribeToHydration = () => () => {};

export function AppChromeClient({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const isHydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false
  );

  if (pathname.startsWith("/login")) {
    return <>{children}</>;
  }

  if (!isHydrated) {
    return (
      <div className="app-shell flex h-screen overflow-hidden">
        <AppChromeSidebarSkeleton />
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {children}
        </main>
      </div>
    );
  }

  return <AppChrome>{children}</AppChrome>;
}

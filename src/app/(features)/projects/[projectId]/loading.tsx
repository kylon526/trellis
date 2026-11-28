"use client";

import { usePathname } from "next/navigation";
import { ProjectRouteLoading } from "@/src/features/resources/ui";

// Shown immediately while a project route renders, and lets Link prefetch
// cache the shared shell for these dynamic routes.
export default function Loading() {
  return <ProjectRouteLoading pathname={usePathname()} />;
}

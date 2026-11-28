"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ProjectRouteLoading } from "@/src/features/resources/ui";
import { useProject } from "../context/ProjectContext";

// Catalog entry points open the selected project or show project creation.
export function ProjectEntryRoute({ children }: { children: ReactNode }) {
  const { currentProject, isLoading } = useProject();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const query = searchParams.toString();
  const destination = currentProject
    ? `/projects/${encodeURIComponent(currentProject.id)}${pathname}${query ? `?${query}` : ""}`
    : null;

  useEffect(() => {
    if (!isLoading && destination) {
      router.replace(`${destination}${window.location.hash}`);
    }
  }, [destination, isLoading, router]);

  if (isLoading || destination) {
    return <ProjectRouteLoading pathname={pathname} label="Opening project…" />;
  }

  return children;
}

"use client";

import { Fragment, type ReactNode } from "react";
import { useParams, usePathname } from "next/navigation";
import { ProjectRouteLoading } from "@/src/features/resources/ui";
import { useProject } from "../context/ProjectContext";

export function ProjectRouteBoundary({ children }: { children: ReactNode }) {
  const { projectId } = useParams<{ projectId: string }>();
  const pathname = usePathname();
  const { currentProject, projects, isLoading } = useProject();

  if (!isLoading && !projects.some(project => project.id === projectId)) {
    return <div role="alert" aria-label="Project unavailable" className="p-6">
      <h1 className="type-heading">Project unavailable</h1>
      <p>This project could not be found. Select a project from the scope selector to continue.</p>
    </div>;
  }

  // Never mount a catalog/editor while the provider still holds the preceding
  // route's project. Key by project so editor drafts cannot cross scopes.
  if (isLoading || currentProject?.id !== projectId) {
    return <ProjectRouteLoading pathname={pathname} label="Loading project…" />;
  }

  return <Fragment key={projectId}>{children}</Fragment>;
}

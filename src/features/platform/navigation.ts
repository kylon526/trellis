export type ProjectSection = "apps" | "keys" | "skills" | "agents" | "mcp-servers" | "analytics" | "playground";

export function getProjectIdFromPath(pathname: string | null | undefined): string | null {
  const match = pathname?.match(/^\/projects\/([^/]+)(?:\/|$)/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function buildProjectHref(
  projectId: string | null | undefined,
  section: ProjectSection = "skills",
  resourceId?: string
): string {
  const prefix = projectId ? `/projects/${encodeURIComponent(projectId)}` : "";
  const resource = resourceId ? `/${encodeURIComponent(resourceId)}` : "";
  return `${prefix}/${section}${resource}`;
}

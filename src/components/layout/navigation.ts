import { getProjectIdFromPath } from "@/src/features/platform";

export type PrimarySectionKey =
  | "apps"
  | "keys"
  | "agents"
  | "analytics"
  | "playground"
  | "skills"
  | "mcpServers";

export interface PrimaryNavItem {
  key: PrimarySectionKey;
  label: string;
  href: string;
  scope: "project" | "library";
}

export const PRIMARY_NAV: PrimaryNavItem[] = [
  { key: "apps", label: "Apps", href: "/apps", scope: "project" },
  { key: "keys", label: "Keys", href: "/keys", scope: "project" },
  { key: "playground", label: "Playground", href: "/playground", scope: "project" },
  {
    key: "analytics",
    label: "Analytics",
    href: "/analytics",
    scope: "project",
  },
  { key: "skills", label: "Skills", href: "/skills", scope: "library" },
  {
    key: "mcpServers",
    label: "MCP Servers",
    href: "/mcp-servers",
    scope: "library",
  },
  { key: "agents", label: "Agents", href: "/agents", scope: "library" },
];

const startsWithSegment = (pathname: string, prefix: string) =>
  pathname === prefix || pathname.startsWith(`${prefix}/`);

export const resolvePrimarySection = (
  pathname: string
): PrimarySectionKey => {
  if (pathname === "/") return "skills";
  const projectId = getProjectIdFromPath(pathname);
  if (projectId) {
    const sectionPath = pathname.replace(/^\/projects\/[^/]+/, "");
    return sectionPath
      ? resolvePrimarySection(sectionPath)
      : "skills";
  }
  if (startsWithSegment(pathname, "/apps")) return "apps";
  if (startsWithSegment(pathname, "/keys")) return "keys";
  if (startsWithSegment(pathname, "/analytics")) return "analytics";
  if (startsWithSegment(pathname, "/playground")) return "playground";
  if (startsWithSegment(pathname, "/agents")) return "agents";
  if (startsWithSegment(pathname, "/skills")) return "skills";
  if (startsWithSegment(pathname, "/mcp-servers")) return "mcpServers";
  return "skills";
};

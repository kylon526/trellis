"use client";

import type { ComponentProps } from "react";
import { BarChart3, Bot, Boxes, FlaskConical, KeyRound, Loader2, Network, Server } from "lucide-react";
import { CatalogLoading, ResourceCatalogLoading, WorkspaceFrame } from "./ResourceCatalog";

// Mirrors each catalog's own loading state so route fallbacks and the mounted
// page share one frame.
const CATALOG_LOADING = {
  apps: { theme: "app", icon: <Boxes />, title: "Apps", actionLabel: "Create App", label: "Loading Apps…" },
  keys: { theme: "keys", icon: <KeyRound />, title: "Keys", actionLabel: "Issue key", label: "Loading keys…" },
  skills: { theme: "skill", icon: <Network />, title: "Skills", actionLabel: "Create Skill", label: "Loading Skills…" },
  agents: { theme: "agent", icon: <Bot />, title: "Agents", actionLabel: "Create Agent", label: "Loading agents…" },
  "mcp-servers": { theme: "mcp", icon: <Server />, title: "MCP Servers", actionLabel: "Add Server", label: "Loading MCP servers…" },
  playground: { theme: "playground", icon: <FlaskConical />, title: "Playground", label: "Loading Playground resources…" },
  analytics: { theme: "analytics", icon: <BarChart3 />, title: "Analytics", label: "Loading cost data…" },
} satisfies Record<string, ComponentProps<typeof ResourceCatalogLoading>>;

export type CatalogSection = keyof typeof CATALOG_LOADING;

export const isCatalogSection = (value: string | undefined): value is CatalogSection =>
  !!value && Object.hasOwn(CATALOG_LOADING, value);

export function ProjectCatalogLoading({ section, label }: { section: CatalogSection; label?: string }) {
  const catalog = CATALOG_LOADING[section];
  return <ResourceCatalogLoading {...catalog} label={label ?? catalog.label} />;
}

/**
 * Loading state for a project route, with or without the /projects/:id prefix:
 * the catalog frame on catalog routes, the section's themed frame on resource
 * routes, and a plain spinner elsewhere.
 */
export function ProjectRouteLoading({ pathname, label }: { pathname: string | null; label?: string }) {
  const [section, resourceId] = (pathname ?? "").replace(/^\/projects\/[^/]+/, "").split("/").filter(Boolean);
  if (isCatalogSection(section)) {
    if (!resourceId) return <ProjectCatalogLoading section={section} label={label} />;
    return <WorkspaceFrame theme={CATALOG_LOADING[section].theme}><CatalogLoading label={label ?? "Loading…"} /></WorkspaceFrame>;
  }

  return <p role="status" className="flex items-center justify-center gap-2 py-10 text-sm font-medium text-slate-500">
    <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-slate-400" />{label ?? "Loading…"}
  </p>;
}

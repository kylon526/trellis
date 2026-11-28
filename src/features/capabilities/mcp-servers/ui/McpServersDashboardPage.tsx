"use client";

import { buildProjectHref } from "@/src/features/platform";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Key, Plus, Server, Trash2 } from "lucide-react";
import { useToast } from "@/src/components/layout/Toast";
import {
  CATALOG_PRIMARY_BUTTON_CLASS, CATALOG_ROW_ACTION_CLASS, CatalogDetail, CatalogEmpty, CatalogEmptyDescription, CatalogLoading, CatalogStatusChip,
  ResourceCatalogFrame, ResourceCatalogList, ResourceCatalogRow, ResourceDeleteDialog,
} from "@/src/features/resources/ui";
import type { MCPServerPublicConfig } from "@/src/features/capabilities";
import { ProjectRequiredPanel, useProject } from "@/src/features/platform";
import { checkServerHealth } from "./checkServerHealth";

const STATUS_STYLES: Record<MCPServerPublicConfig["status"], { chip: string; dot: string }> = {
  Active: { chip: "border-emerald-200 bg-emerald-50 text-emerald-700", dot: "bg-emerald-500" },
  Inactive: { chip: "border-slate-200 bg-slate-50 text-slate-500", dot: "bg-slate-400" },
  Error: { chip: "border-red-200 bg-red-50 text-red-700", dot: "bg-red-500" },
};
const AUTH_LABELS: Record<MCPServerPublicConfig["auth_type"], string> = { none: "No auth", api_key: "API key", bearer: "Bearer token" };

function ServerStatus({ status }: { status: MCPServerPublicConfig["status"] }) {
  const style = STATUS_STYLES[status] ?? STATUS_STYLES.Inactive;
  return <CatalogStatusChip className={style.chip}>
    <span role="img" aria-label={`Server status: ${status}`} className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
    <span aria-hidden="true">{status}</span>
  </CatalogStatusChip>;
}

export function McpServersDashboardPage() {
  const router = useRouter();
  const { addToast } = useToast();
  const { currentProject, isLoading: isProjectLoading } = useProject();
  const projectId = currentProject?.id;
  const hasProject = !!projectId;
  const [servers, setServers] = useState<MCPServerPublicConfig[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [deletingServer, setDeletingServer] =
    useState<MCPServerPublicConfig | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    if (!projectId) {
      setServers([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);

    const fetchServers = async () => {
      try {
        const serversRes = await fetch(
          `/api/mcp-servers?projectId=${projectId}`,
          { signal }
        );
        const data = await serversRes.json();
        if (!serversRes.ok) throw new Error("Failed to load MCP servers.");
        if (signal.aborted) return;
        const loadedServers: MCPServerPublicConfig[] = data.servers || [];
        setServers(loadedServers);
        setIsLoading(false);

        for (const server of loadedServers) {
          void checkServerHealth(server, signal).then((status) => {
            if (signal.aborted || status === server.status) return;
            setServers((current) => current.map((entry) =>
              entry.id === server.id ? { ...entry, status } : entry
            ));
          }).catch((error) => {
            if (!signal.aborted) console.error("Failed to check server health", error);
          });
        }
      } catch (error) {
        if (!signal.aborted) console.error("Failed to fetch servers", error);
      } finally {
        if (!signal.aborted) {
          setIsLoading(false);
        }
      }
    };

    void fetchServers();

    return () => {
      controller.abort();
    };
  }, [projectId]);

  const handleDelete = async (deletingId: string) => {
    if (!currentProject) {
      throw new Error("Select a project before deleting an MCP server.");
    }

    try {
      const response = await fetch(
        `/api/mcp-servers/${deletingId}?projectId=${currentProject.id}`,
        { method: "DELETE" }
      );
      const payload = (await response.json().catch(() => null)) as {
        error?: string | { message?: string };
      } | null;

      if (!response.ok) {
        throw new Error(typeof payload?.error === "string" ? payload.error : payload?.error?.message || "Failed to delete resource");
      }

      setServers((current) =>
        current.filter((server) => server.id !== deletingId)
      );
      addToast("MCP server deleted", "success");
    } catch (error) {
      console.error("Failed to delete server", error);
      throw error;
    }
  };

  return (
    <ResourceCatalogFrame
      testId="mcp-servers-dashboard-page"
      theme="mcp"
      icon={<Server />}
      title="MCP Servers"
      count={hasProject && !isProjectLoading && !isLoading ? servers.length : undefined}
      action={
        <button
          type="button"
          data-testid="mcp-servers-dashboard-add-server"
          className={CATALOG_PRIMARY_BUTTON_CLASS}
          onClick={() => {
            if (!hasProject) return;
            router.push(buildProjectHref(projectId, "mcp-servers", "new"));
          }}
          disabled={!hasProject}
          title={hasProject ? undefined : "Select a project before creating MCP servers."}
        >
          <Plus aria-hidden="true" />Add Server
        </button>
      }
    >
      {isProjectLoading ? (
        <p role="status" className="py-10 text-center text-pane-body font-medium text-slate-500">Loading project…</p>
      ) : !projectId ? (
        <ProjectRequiredPanel tone="emerald" className="m-3.5" resourceLabel="MCP servers" />
      ) : isLoading ? (
        <CatalogLoading label="Loading MCP servers…" />
      ) : servers.length === 0 ? (
        <CatalogEmpty icon={<Server />} title="No MCP servers yet">
          <CatalogEmptyDescription>MCP servers connect external tools, databases, and APIs to your Skills and Agents. Add your first server to get started.</CatalogEmptyDescription>
        </CatalogEmpty>
      ) : (
        <ResourceCatalogList label="MCP servers">
          {servers.map((server) => (
            <ResourceCatalogRow
              key={server.id}
              id={`mcp-server-${server.id}`}
              testId="mcp-servers-dashboard-server-card"
              linkTestId="mcp-servers-dashboard-edit-server"
              dataAttributes={{ "data-server-id": server.id }}
              href={buildProjectHref(projectId, "mcp-servers", server.id)}
              icon={<Server />}
              name={server.name}
              status={<ServerStatus status={server.status} />}
              description={<span className="font-mono text-pane-meta">{server.url}</span>}
              details={
                <CatalogDetail icon={<Key aria-hidden="true" />} className="lg:w-[7.5rem]">
                  {AUTH_LABELS[server.auth_type] ?? server.auth_type}
                </CatalogDetail>
              }
              action={
                <button
                  type="button"
                  data-testid="mcp-servers-dashboard-delete-server"
                  onClick={() => setDeletingServer(server)}
                  className={CATALOG_ROW_ACTION_CLASS}
                  title="Delete MCP server"
                  aria-label={`Delete MCP server ${server.name}`}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              }
            />
          ))}
        </ResourceCatalogList>
      )}
      {deletingServer ? (
        <ResourceDeleteDialog
          key={`${projectId}:${deletingServer.id}`}
          projectId={projectId || ""} kind="mcp-server" id={deletingServer.id}
          name={deletingServer.name} label="MCP server"
          onClose={() => setDeletingServer(null)}
          onConfirm={() => handleDelete(deletingServer.id)}
        />
      ) : null}
    </ResourceCatalogFrame>
  );
}

export default McpServersDashboardPage;

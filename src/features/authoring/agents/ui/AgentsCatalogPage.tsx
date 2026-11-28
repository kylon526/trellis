"use client";

import { buildProjectHref } from "@/src/features/platform";

import { useEffect, useState } from "react";
import { Bot, Network, Plus, Trash2 } from "lucide-react";
import { ConfirmationDialog } from "@/src/components/ui/ConfirmationDialog";
import { EntityIdentityDialog, ProjectRequiredPanel, useProject } from "@/src/features/platform";
import type { AgentConfig } from "@/src/features/authoring";
import {
  CATALOG_PRIMARY_BUTTON_CLASS, CATALOG_ROW_ACTION_CLASS, CatalogDetail, CatalogEmpty, CatalogEmptyDescription, CatalogError, CatalogFilters,
  CatalogLoading, CatalogNoMatches, CatalogUpdatedAt, pluralize, ReleaseStatusBadge, ResourceCatalogFrame,
  ResourceCatalogList, ResourceCatalogRow, useCatalogFilters,
} from "@/src/features/resources/ui";
import { filterResources, getResourceTags } from "@/src/features/resources/catalog";

type AgentSummary = Pick<AgentConfig, "id" | "name" | "tags" | "skills" | "draft_revision"> & {
  description: string | null;
  updated_at?: string;
  /** Newest release; absent on an Agent created in this session. */
  latest_release?: { version: number; source_revision: number } | null;
};

function isAgentSummary(value: unknown): value is AgentSummary {
  if (!value || typeof value !== "object") return false;
  return "id" in value && typeof value.id === "string" &&
    "name" in value && typeof value.name === "string" &&
    "description" in value && (value.description === null || typeof value.description === "string");
}

function responseError(payload: unknown, fallback: string) {
  return payload && typeof payload === "object" &&
    "error" in payload && typeof payload.error === "string"
    ? payload.error
    : fallback;
}

function AgentsCatalog({ projectId, isProjectLoading }: {
  projectId?: string;
  isProjectLoading: boolean;
}) {
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [loadedAt, setLoadedAt] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [deletingAgent, setDeletingAgent] = useState<AgentSummary | null>(null);
  const filters = useCatalogFilters();
  const matchingAgents = filterResources(agents, filters.query, filters.tag);

  useEffect(() => {
    if (!projectId || isProjectLoading) return;
    const controller = new AbortController();

    async function loadAgents() {
      setIsLoading(true);
      setLoadError(null);
      try {
        const response = await fetch(`/api/agents?projectId=${projectId}`, {
          signal: controller.signal,
        });
        const payload = await response.json();
        if (!response.ok) {
          throw new Error(responseError(payload, "Failed to load agents."));
        }
        if (!Array.isArray(payload?.agents) || !payload.agents.every(isAgentSummary)) {
          throw new Error("Failed to load agents. Please try again.");
        }
        if (!controller.signal.aborted) { setAgents(payload.agents); setLoadedAt(Date.now()); }
      } catch (error) {
        if (!controller.signal.aborted) {
          setLoadError(error instanceof Error ? error.message : "Failed to load agents.");
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }

    void loadAgents();
    return () => controller.abort();
  }, [projectId, isProjectLoading, reloadKey]);

  const createAgent = async (name: string, description: string) => {
    if (!projectId) return false;
    const response = await fetch("/api/agents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        project_id: projectId,
        name,
        description,
        system_prompt: "",
        skills: [],
      }),
    });
    const payload = await response.json();
    if (!response.ok || !isAgentSummary(payload?.agent)) {
      throw new Error(responseError(payload, "Failed to create agent."));
    }
    setLoadedAt(Date.now());
    setAgents(current => [payload.agent, ...current]);
  };

  const deleteAgent = async () => {
    if (!projectId || !deletingAgent) return;
    const response = await fetch(`/api/agents/${deletingAgent.id}?projectId=${projectId}`, {
      method: "DELETE",
    });
    const payload = await response.json();
    if (!response.ok || payload?.success !== true) {
      throw new Error(responseError(payload, "Failed to delete agent."));
    }
    setAgents(current => current.filter(agent => agent.id !== deletingAgent.id));
  };

  return (
    <ResourceCatalogFrame
      theme="agent"
      icon={<Bot />}
      title="Agents"
      count={projectId && !isProjectLoading && !isLoading && !loadError ? agents.length : undefined}
      action={
        <button
          type="button"
          className={CATALOG_PRIMARY_BUTTON_CLASS}
          disabled={!projectId || isProjectLoading || isLoading || Boolean(loadError)}
          onClick={() => setIsCreateOpen(true)}
        >
          <Plus aria-hidden="true" />
          Create Agent
        </button>
      }
      toolbar={projectId && agents.length > 0 ? (
        <CatalogFilters appearance="toolbar" resourceLabel="Agents" query={filters.query} tag={filters.tag}
          tags={getResourceTags(agents)} onQueryChange={filters.setQuery} onTagChange={filters.setTag} onClear={filters.clear} />
      ) : undefined}
    >
      {isProjectLoading ? (
        <p role="status" className="py-10 text-center text-sm font-medium text-slate-500">Loading project…</p>
      ) : !projectId ? (
        <ProjectRequiredPanel tone="fuchsia" className="m-3.5" resourceLabel="agents" />
      ) : isLoading ? (
        <CatalogLoading label="Loading agents…" />
      ) : loadError ? (
        <CatalogError message={loadError} alertLabel="Agents load error" retryLabel="Retry loading agents"
          onRetry={() => setReloadKey(value => value + 1)} />
      ) : agents.length === 0 ? (
        <CatalogEmpty icon={<Bot />} title="No agents yet">
          <CatalogEmptyDescription>Agents reason about requests and execute their attached Skills. Create an agent to get started.</CatalogEmptyDescription>
        </CatalogEmpty>
      ) : matchingAgents.length === 0 ? (
        <CatalogNoMatches resourceLabel="Agents" onClear={filters.clear} />
      ) : (
        <ResourceCatalogList label="Agents">
          {matchingAgents.map(agent => {
            const latest = agent.latest_release ?? null;
            return (
              <ResourceCatalogRow
                key={agent.id}
                id={`agent-${agent.id}`}
                href={buildProjectHref(projectId, "agents", agent.id)}
                icon={<Bot />}
                name={agent.name}
                description={agent.description}
                tags={agent.tags}
                status={
                  <ReleaseStatusBadge
                    latestVersion={latest?.version ?? null}
                    hasUnreleasedChanges={!!latest && (agent.draft_revision ?? 0) > latest.source_revision}
                  />
                }
                details={<>
                  <CatalogDetail icon={<Network aria-hidden="true" />} className="lg:w-[7.5rem]">
                    {pluralize(agent.skills?.length ?? 0, "Skill")}
                  </CatalogDetail>
                  {agent.updated_at && <CatalogUpdatedAt value={agent.updated_at} now={loadedAt} />}
                </>}
                action={
                  <button
                    type="button"
                    aria-label={`Delete agent ${agent.name}`}
                    title="Delete Agent"
                    onClick={() => setDeletingAgent(agent)}
                    className={CATALOG_ROW_ACTION_CLASS}
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                }
              />
            );
          })}
        </ResourceCatalogList>
      )}

      {isCreateOpen ? (
        <EntityIdentityDialog
          mode="create"
          entityLabel="Agent"
          onClose={() => setIsCreateOpen(false)}
          onSubmit={createAgent}
        />
      ) : null}
      {deletingAgent ? (
        <ConfirmationDialog
          title={`Delete agent "${deletingAgent.name}"?`}
          description="This permanently deletes the agent. Attached Skills remain available in the Skills catalog."
          confirmLabel="Delete Agent"
          onClose={() => setDeletingAgent(null)}
          onConfirm={deleteAgent}
        />
      ) : null}
    </ResourceCatalogFrame>
  );
}

export function AgentsCatalogPage() {
  const { currentProject, isLoading } = useProject();
  return (
    <AgentsCatalog
      key={currentProject?.id || "no-project"}
      projectId={currentProject?.id}
      isProjectLoading={isLoading}
    />
  );
}

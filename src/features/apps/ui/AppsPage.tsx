"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Boxes, Plus, Waypoints } from "lucide-react";
import { EntityIdentityDialog, ProjectRequiredPanel, useProject, buildProjectHref } from "@/src/features/platform";
import { WORKSTATION_SMALL_BUTTON_CLASS } from "@/src/features/authoring/workspace/ui/WorkstationHeader";
import {
  CATALOG_PRIMARY_BUTTON_CLASS, CatalogDetail, CatalogEmpty, CatalogEmptyDescription, CatalogError, CatalogLoading, CatalogUpdatedAt, pluralize,
  ReleaseStatusBadge, ResourceCatalogFrame, ResourceCatalogList, ResourceCatalogRow,
} from "@/src/features/resources/ui";
import type { AppListItem, AppRecord } from "../types";
import { appRequest } from "./api";
import { OneTimeCredential } from "./OneTimeCredential";

export function AppsPage() {
  const { currentProject, isLoading: isProjectLoading } = useProject();
  const projectId = currentProject?.id;
  const [apps, setApps] = useState<AppListItem[]>([]);
  const [loadedAt, setLoadedAt] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [created, setCreated] = useState<{ app: AppRecord; previewCredential: string }>();
  useEffect(() => {
    if (!projectId) return;
    let active = true;
    appRequest<{ apps: AppListItem[] }>(`/api/projects/${projectId}/apps`)
      .then(result => { if (active) { setApps(result.apps); setLoadedAt(Date.now()); setError(""); } })
      .catch(error => { if (active) setError(error.message); })
      .finally(() => { if (active) setIsLoading(false); });
    return () => { active = false; };
  }, [projectId, reload]);
  const isReady = !!projectId && !isProjectLoading && !isLoading && !error;

  return <ResourceCatalogFrame theme="app" icon={<Boxes />} title="Apps" count={isReady ? apps.length : undefined}
    action={<button type="button" className={CATALOG_PRIMARY_BUTTON_CLASS} disabled={!projectId || isProjectLoading} onClick={() => setIsCreateOpen(true)}>
      <Plus aria-hidden="true" />Create App
    </button>}>
    {created && <div className="border-b border-slate-200 p-3.5">
      <OneTimeCredential title={`Preview credential for ${created.app.name}`} credential={created.previewCredential}
        copyLabel="Copy preview credential" dismissLabel="Dismiss credential" onDismiss={() => setCreated(undefined)}>
        {projectId && <Link className={WORKSTATION_SMALL_BUTTON_CLASS} href={buildProjectHref(projectId, "apps", created.app.id)}>
          Open {created.app.name}<ArrowRight aria-hidden="true" />
        </Link>}
      </OneTimeCredential>
    </div>}

    {isProjectLoading ? (
      <p role="status" className="py-10 text-center text-sm font-medium text-slate-500">Loading project…</p>
    ) : !projectId ? (
      <ProjectRequiredPanel tone="sky" className="m-3.5" resourceLabel="Apps" />
    ) : isLoading ? (
      <CatalogLoading label="Loading Apps…" />
    ) : error ? (
      <CatalogError message={error} retryLabel="Retry loading Apps" onRetry={() => { setIsLoading(true); setReload(value => value + 1); }} />
    ) : apps.length === 0 ? (
      <CatalogEmpty icon={<Boxes />} title="No Apps yet">
        <CatalogEmptyDescription>Apps compose released Skills and Agents behind stable entry points, test them in preview, and publish versioned production endpoints.</CatalogEmptyDescription>
      </CatalogEmpty>
    ) : (
      <ResourceCatalogList label="Apps">
        {apps.map(app => <ResourceCatalogRow key={app.id} id={`app-${app.id}`} href={buildProjectHref(projectId, "apps", app.id)}
          icon={<Boxes />} name={app.name} description={app.description}
          status={<ReleaseStatusBadge latestVersion={app.latest_release?.version ?? null}
            hasUnreleasedChanges={!!app.latest_release && app.composition_revision > app.latest_release.source_composition_revision} />}
          details={<>
            <CatalogDetail icon={<Waypoints aria-hidden="true" />} className="lg:w-[7.5rem]">{pluralize(app.composition_json.entry_points.length, "entry point")}</CatalogDetail>
            <CatalogUpdatedAt value={app.updated_at} now={loadedAt} />
          </>} />)}
      </ResourceCatalogList>
    )}

    {isCreateOpen && projectId ? <EntityIdentityDialog mode="create" entityLabel="App"
      descriptionPlaceholder="Describe what this App offers its callers."
      onClose={() => setIsCreateOpen(false)}
      onSubmit={async (name, description) => {
        const result = await appRequest<{ app: AppRecord; previewCredential: string }>(`/api/projects/${projectId}/apps`, { method: "POST", body: JSON.stringify({ name, description }) });
        setCreated(result); setLoadedAt(Date.now()); setApps(previous => [...previous, { ...result.app, latest_release: null }]);
      }} /> : null}
  </ResourceCatalogFrame>;
}

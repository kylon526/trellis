"use client";

import Link from "next/link";
import { useEffect, useId, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Boxes, CalendarClock, Clock, KeyRound, Plus, Search, Waypoints } from "lucide-react";
import { ConfirmationDialog } from "@/src/components/ui/ConfirmationDialog";
import { buildProjectHref, ProjectRequiredPanel, useProject } from "@/src/features/platform";
import {
  CATALOG_ICON_TILE_CLASS, CATALOG_PRIMARY_BUTTON_CLASS, CATALOG_TOOLBAR_CLASS, CATALOG_TOOLBAR_FIELD_CLASS, CatalogEmpty, CatalogEmptyDescription,
  CatalogError, CatalogLoading, CatalogStatusChip, formatUpdatedLabel, ResourceCatalogFrame, WORKSPACE_ENTITY_THEME, WORKSTATION_GHOST_SMALL_BUTTON_CLASS, WORKSTATION_SMALL_BUTTON_CLASS,
} from "@/src/features/resources/ui";
import type { AppKey, KeyInventory } from "../types";
import { formatInstant } from "../retirement";
import { appRequest } from "./api";
import { OneTimeCredentialDialog } from "./OneTimeCredentialDialog";
import { ProductionKeyDialog } from "./ProductionKeyDialog";

type InventoryApp = KeyInventory["apps"][number];
type StatusFilter = "active" | "all";
/** Filters a single App's keys to its preview credential or one release. */
const PREVIEW_SCOPE = "preview";

const isExpired = (key: AppKey) => !!key.expires_at && new Date(key.expires_at).getTime() <= Date.now();
const isActive = (key: AppKey) => !key.revoked_at && !isExpired(key);
const appName = (app: InventoryApp) => app.name || "Untitled App";
const keyLabel = (key: AppKey) => key.kind === "production" ? key.label || "App access" : "Preview credential";
const includesText = (value: string, search: string) => value.toLowerCase().includes(search);
/** "in 4 weeks", "2 hours ago", or a calendar date beyond a month away. */
const relativeTime = (value: string) => formatUpdatedLabel(value, Date.now());

/** Mirrors filters into the URL without a navigation, so links can open the page filtered. */
function useKeyFilters() {
  const search = useSearchParams();
  const update = (changes: Record<string, string | undefined>) => {
    const url = new URL(window.location.href);
    for (const [name, value] of Object.entries(changes)) {
      if (value) url.searchParams.set(name, value); else url.searchParams.delete(name);
    }
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  };
  return {
    query: search.get("q") ?? "",
    appId: search.get("app") ?? "",
    scope: search.get("release") ?? "",
    status: (search.get("status") === "all" ? "all" : "active") as StatusFilter,
    setQuery: (value: string) => update({ q: value }),
    setApp: (value: string) => update({ app: value, release: undefined }),
    setScope: (value: string) => update({ release: value }),
    setStatus: (value: StatusFilter) => update({ status: value === "all" ? value : undefined }),
  };
}

/** Preview first, then production keys by newest release; active keys before inactive ones. */
function sortKeys(keys: AppKey[], versions: Map<string, number>) {
  const rank = (key: AppKey) => key.app_release_id ? versions.get(key.app_release_id) ?? 0 : Number.MAX_SAFE_INTEGER;
  return [...keys].sort((a, b) => Number(isActive(b)) - Number(isActive(a)) || rank(b) - rank(a) || b.created_at.localeCompare(a.created_at));
}

export function KeysPage() {
  const { currentProject, isLoading: isProjectLoading } = useProject();
  const projectId = currentProject?.id;
  const filterId = useId();
  const filters = useKeyFilters();
  const [inventory, setInventory] = useState<KeyInventory>();
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [reload, setReload] = useState(0);
  const [issuing, setIssuing] = useState(false);
  const [creatingPreview, setCreatingPreview] = useState<string>();
  /** A newly issued credential, shown once in a dialog. */
  const [revealed, setRevealed] = useState<{ title: string; credential: string; production: boolean }>();
  const [revoking, setRevoking] = useState<{ key: AppKey; app: InventoryApp }>();
  useEffect(() => {
    if (!projectId) return;
    let active = true;
    appRequest<KeyInventory>(`/api/projects/${projectId}/keys`)
      .then(result => { if (active) { setInventory(result); setError(""); } })
      .catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [projectId, reload]);
  const refresh = () => setReload(value => value + 1);

  const apps = inventory?.apps ?? [];
  const selectedApp = apps.find(app => app.id === filters.appId);
  const versions = new Map(apps.flatMap(app => app.releases.map(release => [release.id, release.version] as const)));
  const activeCount = inventory?.keys.filter(isActive).length;
  // Search matches an App's name (showing all of its keys), a key's label, or its allowed entry points.
  const search = filters.query.trim().toLowerCase();
  const groups = (selectedApp ? [selectedApp] : apps).map(app => {
    const appMatches = !search || includesText(appName(app), search);
    const keys = sortKeys(inventory?.keys.filter(key => key.app_id === app.id
      && (filters.status === "all" || isActive(key))
      && (!selectedApp || !filters.scope || (filters.scope === PREVIEW_SCOPE ? key.app_release_id === null : key.app_release_id === filters.scope))
      && (appMatches || [keyLabel(key), ...key.allowed_entry_point_ids].some(value => includesText(value, search)))) ?? [], versions);
    return { app, keys, appMatches };
  }).filter(group => group.appMatches || group.keys.length > 0);

  const createPreview = async (app: InventoryApp) => {
    if (!projectId) return;
    setCreatingPreview(app.id); setActionError("");
    try {
      const result = await appRequest<{ credential: string }>(`/api/projects/${projectId}/apps/${app.id}/keys`, { method: "POST" });
      setRevealed({ title: `Preview credential for ${appName(app)}`, credential: result.credential, production: false });
      refresh();
    } catch (error) { setActionError(error instanceof Error ? error.message : "Could not issue preview access."); }
    finally { setCreatingPreview(undefined); }
  };

  const toolbar = inventory && apps.length > 0 ? <div className={CATALOG_TOOLBAR_CLASS}>
    <label htmlFor={`${filterId}-search`} className="sr-only">Search keys</label>
    <div className="relative min-w-48 max-w-sm flex-1">
      <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
      <input id={`${filterId}-search`} type="search" value={filters.query} onChange={event => filters.setQuery(event.target.value)}
        placeholder="Search labels, Apps, or entry points" className={`${CATALOG_TOOLBAR_FIELD_CLASS} w-full pl-8 pr-2.5 placeholder:text-slate-400`} />
    </div>
    <label htmlFor={`${filterId}-app`} className="sr-only">Filter by App</label>
    <select id={`${filterId}-app`} className={`${CATALOG_TOOLBAR_FIELD_CLASS} min-w-40 px-2`} value={selectedApp?.id ?? ""} onChange={event => filters.setApp(event.target.value)}>
      <option value="">All Apps</option>
      {apps.map(app => <option key={app.id} value={app.id}>{appName(app)}</option>)}
    </select>
    {selectedApp && <>
      <label htmlFor={`${filterId}-scope`} className="sr-only">Filter by key scope</label>
      <select id={`${filterId}-scope`} className={`${CATALOG_TOOLBAR_FIELD_CLASS} min-w-36 px-2`} value={filters.scope} onChange={event => filters.setScope(event.target.value)}>
        <option value="">All scopes</option>
        <option value={PREVIEW_SCOPE}>Preview</option>
        {selectedApp.releases.map(release => <option key={release.id} value={release.id}>v{release.version}</option>)}
      </select>
    </>}
    <label htmlFor={`${filterId}-status`} className="sr-only">Filter by key status</label>
    <select id={`${filterId}-status`} className={`${CATALOG_TOOLBAR_FIELD_CLASS} min-w-36 px-2`} value={filters.status} onChange={event => filters.setStatus(event.target.value as StatusFilter)}>
      <option value="active">Active keys</option>
      <option value="all">All keys</option>
    </select>
  </div> : undefined;

  return <ResourceCatalogFrame theme="keys" icon={<KeyRound />} title="Keys" count={activeCount}
    action={<button type="button" className={CATALOG_PRIMARY_BUTTON_CLASS} disabled={!inventory} onClick={() => setIssuing(true)}>
      <Plus aria-hidden="true" />Issue key
    </button>} toolbar={toolbar}>
    {actionError && <div className="border-b border-slate-200 p-3.5">
      <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-pane-meta text-red-800">{actionError}</p>
    </div>}

    {isProjectLoading ? <CatalogLoading label="Loading project…" />
      : !projectId ? <ProjectRequiredPanel tone="rose" className="m-3.5" resourceLabel="keys" />
        : error ? <CatalogError message={error} retryLabel="Retry loading keys" onRetry={refresh} />
          : !inventory ? <CatalogLoading label="Loading keys…" />
            : !apps.length ? <CatalogEmpty icon={<KeyRound />} title="No Apps yet">
              <CatalogEmptyDescription>Keys authorize callers of an App’s preview and production endpoints. Create an App to issue its first key.</CatalogEmptyDescription>
              <Link className={`${WORKSTATION_SMALL_BUTTON_CLASS} mt-1.5`} href={buildProjectHref(projectId, "apps")}>Go to Apps<ArrowRight aria-hidden="true" /></Link>
            </CatalogEmpty>
              : !groups.length ? <CatalogEmpty icon={<Search />} title="No keys match your search">
                <CatalogEmptyDescription>Search looks at key labels, App names, and allowed entry points.</CatalogEmptyDescription>
                <button type="button" className={`${WORKSTATION_SMALL_BUTTON_CLASS} mt-1.5`} onClick={() => filters.setQuery("")}>Clear search</button>
              </CatalogEmpty>
              : <div role="region" aria-label="App keys" className="divide-y divide-slate-200">
                {groups.map(({ app, keys }) => <AppKeyGroup key={app.id} projectId={projectId} app={app} keys={keys} versions={versions}
                  hasActivePreview={inventory.keys.some(key => key.app_id === app.id && key.kind === "preview" && isActive(key))}
                  showPreviewAction={!filters.scope || filters.scope === PREVIEW_SCOPE || !selectedApp}
                  creatingPreview={creatingPreview === app.id} onCreatePreview={() => void createPreview(app)}
                  onRevoke={key => setRevoking({ key, app })} />)}
              </div>}

    {issuing && projectId && inventory && <ProductionKeyDialog projectId={projectId} apps={apps}
      initialAppId={selectedApp?.id} initialReleaseId={filters.scope === PREVIEW_SCOPE ? undefined : filters.scope}
      onCancel={() => setIssuing(false)}
      onIssued={({ label, credential }) => { setIssuing(false); setRevealed({ title: `Production key “${label}”`, credential, production: true }); refresh(); }} />}

    {revealed && <OneTimeCredentialDialog title={revealed.title} credential={revealed.credential}
      copyLabel={revealed.production ? "Copy production credential" : "Copy preview credential"}
      dismissLabel={revealed.production ? "Dismiss production credential" : "Dismiss preview credential"} onClose={() => setRevealed(undefined)} />}

    {revoking && projectId && <ConfirmationDialog intent="save" title={`Revoke ${revoking.key.kind === "preview" ? "preview credential" : revoking.key.label || "credential"}?`}
      description="Requests using this credential will stop working right away. This can’t be undone."
      confirmLabel="Revoke credential" pendingLabel="Revoking…" onClose={() => setRevoking(undefined)} onConfirm={async () => {
        await appRequest(`/api/projects/${projectId}/apps/${revoking.app.id}/keys/${revoking.key.id}`, { method: "DELETE" });
        refresh();
      }} />}
  </ResourceCatalogFrame>;
}

function AppKeyGroup({ projectId, app, keys, versions, hasActivePreview, showPreviewAction, creatingPreview, onCreatePreview, onRevoke }: {
  projectId: string; app: InventoryApp; keys: AppKey[]; versions: Map<string, number>;
  hasActivePreview: boolean; showPreviewAction: boolean; creatingPreview: boolean;
  onCreatePreview: () => void; onRevoke: (key: AppKey) => void;
}) {
  const headingId = useId();
  const name = appName(app);
  return <section aria-labelledby={headingId} className="px-3.5 py-3 max-lg:px-3">
    <div className="flex flex-wrap items-center gap-2">
      <span aria-hidden="true" style={WORKSPACE_ENTITY_THEME.app.style} className={`${CATALOG_ICON_TILE_CLASS} h-6 w-6 [&_svg]:h-3.5 [&_svg]:w-3.5`}><Boxes /></span>
      <h2 id={headingId} className="min-w-0 truncate text-pane-section font-[650] text-slate-900">{name}</h2>
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {showPreviewAction && !hasActivePreview && <button type="button" className={WORKSTATION_SMALL_BUTTON_CLASS} disabled={creatingPreview} onClick={onCreatePreview}>
          <Plus aria-hidden="true" />Create preview credential<span className="sr-only"> for {name}</span>
        </button>}
        <Link className={WORKSTATION_GHOST_SMALL_BUTTON_CLASS} href={buildProjectHref(projectId, "apps", app.id)}>Open App<span className="sr-only"> {name}</span><ArrowRight aria-hidden="true" /></Link>
      </div>
    </div>
    {keys.length ? <ul aria-label={`${name} keys`} className="mt-2.5 divide-y divide-slate-100 overflow-hidden rounded-[9px] border border-slate-200">
      {keys.map(key => <KeyRow key={key.id} appKey={key} version={key.app_release_id ? versions.get(key.app_release_id) : undefined} onRevoke={() => onRevoke(key)} />)}
    </ul> : <p className="mt-2.5 rounded-[9px] border border-dashed border-slate-300 px-3 py-2.5 text-pane-meta text-slate-500">No keys match these filters.</p>}
  </section>;
}

function KeyRow({ appKey: key, version, onRevoke }: { appKey: AppKey; version?: number; onRevoke: () => void }) {
  const expired = isExpired(key), inactive = !!key.revoked_at || expired;
  const production = key.kind === "production";
  return <li className={`flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 pl-3 pr-2 ${inactive ? "bg-slate-50" : "bg-white"}`}>
    <KeyRound aria-hidden="true" className={`h-4 w-4 shrink-0 ${inactive ? "text-slate-300" : "text-[var(--entity-500)]"}`} />
    <div className="min-w-0 flex-1">
      <p className="flex flex-wrap items-center gap-2 text-pane-body">
        <span className={`font-semibold ${inactive ? "text-slate-500" : "text-slate-900"}`}>{keyLabel(key)}</span>
        <code className="font-mono text-pane-meta text-slate-500">{key.display_prefix}…</code>
        <CatalogStatusChip className="border-slate-200 bg-white text-slate-600">{production ? <><span className="sr-only">Release </span>v{version ?? "?"}</> : "Preview"}</CatalogStatusChip>
        {key.revoked_at ? <CatalogStatusChip className="border-slate-200 bg-white text-slate-500">Revoked</CatalogStatusChip>
          : expired ? <CatalogStatusChip className="border-slate-200 bg-white text-slate-500">Expired</CatalogStatusChip>
            : <CatalogStatusChip className="border-emerald-200 bg-emerald-50 text-emerald-700">Active</CatalogStatusChip>}
      </p>
      <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-pane-meta text-slate-500 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0 [&_svg]:text-slate-400">
        {production ? <>
          <span className="inline-flex min-w-0 items-center gap-1.5" title="Permitted entry points">
            <Waypoints aria-hidden="true" /><span className="sr-only">Entry points: </span>
            <span className="break-all font-mono text-slate-600">{key.allowed_entry_point_ids.join(", ")}</span>
          </span>
          <KeyTime icon={<CalendarClock aria-hidden="true" />} label={expired ? "Expired" : "Expires"} value={key.expires_at} />
        </> : <span>Authorizes preview calls against the saved working composition</span>}
        <KeyTime icon={<Clock aria-hidden="true" />} label="Issued" value={key.created_at} />
      </p>
    </div>
    {!inactive && <button type="button" className={`${WORKSTATION_GHOST_SMALL_BUTTON_CLASS} shrink-0 hover:bg-red-50 hover:text-red-700`} onClick={onRevoke}>
      Revoke<span className="sr-only"> {production ? key.label || "credential" : "preview credential"}</span>
    </button>}
  </li>;
}

/** A labeled, relative key timestamp; hovering shows the exact time. A null expiry reads "No expiry". */
function KeyTime({ icon, label, value }: { icon: ReactNode; label: string; value: string | null }) {
  return <span className="inline-flex items-center gap-1.5 whitespace-nowrap">{icon}
    {value ? <span>{label} <time dateTime={value} title={formatInstant(value)}>{relativeTime(value)}</time></span> : "No expiry"}
  </span>;
}

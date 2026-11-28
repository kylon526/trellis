"use client";

import { useCallback, useEffect, useId, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ArrowUpCircle, Bot, Boxes, Loader2, Network, Plus, Save } from "lucide-react";
import { buildProjectHref } from "@/src/features/platform";
import { useUnsavedChangesGuard } from "@/src/features/authoring/workspace/useUnsavedChangesGuard";
import { registerWorkspaceUnsavedChangesGuard } from "@/src/features/authoring/workspace/unsavedChangesRegistry";
import { WORKSPACE_ENTITY_THEME } from "@/src/features/authoring/workspace/ui/workspaceEntityTheme";
import {
  WorkstationHeader,
  WorkstationSaveState,
  WORKSTATION_GHOST_BUTTON_CLASS,
  WORKSTATION_GHOST_SMALL_BUTTON_CLASS,
  WORKSTATION_PRIMARY_BUTTON_CLASS,
  WORKSTATION_SMALL_BUTTON_CLASS,
  type WorkstationViewOption,
} from "@/src/features/authoring/workspace/ui/WorkstationHeader";
import {
  ConfigSection,
  CONFIG_HELP_CLASS,
  CONFIG_LABEL_CLASS,
  CONFIG_PAGE_CLASS,
  configControlClass,
} from "@/src/features/authoring/workspace/ui/SettingsForm";
import { STATUS_CHIP_CLASS, workingRevisionText, type WorkingCopySummary } from "@/src/features/authoring/releases/ui/ReleaseWorkbench";
import { useReleaseDraft } from "@/src/features/authoring/releases/ui/useReleaseDraft";
import { useResourceReleases } from "@/src/features/authoring/releases/ui/useResourceReleases";
import type { AppRecord, AppEntryPoint, AppRelease } from "../types";
import { appRequest } from "./api";
import { AppPreview } from "./AppPreview";
import { AppReleasesView } from "./AppReleasesPanel";
import { entryPointIdFor } from "./entryPointId";

export type ReleaseOption = { id: string; kind: "skill" | "agent"; resource_id: string; name: string; version: number };
type AppView = "composition" | "preview" | "releases";

const NEWER_CHIP_CLASS = `${STATUS_CHIP_CLASS} border-amber-200 bg-amber-50 text-amber-800`;

const APP_VIEWS: Array<WorkstationViewOption<AppView>> = [
  { id: "composition", label: "Composition" },
  { id: "preview", label: "Preview" },
  { id: "releases", label: "Releases" },
];

function initialView(search: URLSearchParams): AppView {
  const requested = search.get("view");
  if (requested === "preview" || requested === "releases" || requested === "composition") return requested;
  return search.get("release") ? "releases" : "composition";
}

export function AppEditorPage({ projectId, appId }: { projectId: string; appId: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const base = `/api/projects/${projectId}/apps/${appId}`;
  const [saved, setSaved] = useState<AppRecord>();
  const [draft, setDraft] = useState<AppRecord>();
  const [options, setOptions] = useState<ReleaseOption[]>([]);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<AppView>(() => initialView(search));
  const [releaseId, setReleaseId] = useState<string | null>(() => search.get("release"));
  const [focusComposer, setFocusComposer] = useState(false);
  const releases = useResourceReleases({ kind: "app", projectId, resourceId: appId, enabled: true, selectedReleaseId: releaseId });
  const panelBaseId = useId();
  const tabId = (target: AppView) => `${panelBaseId}-tab-${target}`;
  const panelId = (target: AppView) => `${panelBaseId}-panel-${target}`;
  const theme = WORKSPACE_ENTITY_THEME.app;
  const { setLastSavedSnapshot, setCurrentSnapshot, confirmBeforeLeave, registerSaveHandler, modal } = useUnsavedChangesGuard<AppRecord>({ draftKey: `app-draft:${projectId}:${appId}` });
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);
  useEffect(() => {
    let active = true;
    Promise.all([appRequest<{ app: AppRecord }>(base), appRequest<{ resources: ReleaseOption[] }>(`/api/projects/${projectId}/apps/resources`)])
      .then(([result, choices]) => { if (active) { setSaved(result.app); setDraft(result.app); setLastSavedSnapshot(result.app); setOptions(choices.resources); } })
      .catch(error => { if (active) setLoadError(error.message); });
    return () => { active = false; };
  }, [base, projectId, setLastSavedSnapshot]);
  useEffect(() => registerWorkspaceUnsavedChangesGuard(confirmBeforeLeave), [confirmBeforeLeave]);
  useEffect(() => { if (draft) setCurrentSnapshot(draft); }, [draft, setCurrentSnapshot]);
  function changePoint(index: number, patch: Partial<AppEntryPoint>) {
    setDraft(previous => previous && ({ ...previous, composition_json: { entry_points: previous.composition_json.entry_points.map((point, i) => i === index ? { ...point, ...patch } : point) } }));
  }
  const save = useCallback(async () => {
    if (!draft || !saved) return false;
    setBusy(true); setError("");
    try {
      const { app } = await appRequest<{ app: AppRecord }>(base, { method: "PATCH", body: JSON.stringify({ name: draft.name, description: draft.description, composition: draft.composition_json, expectedRevision: saved.composition_revision }) });
      setSaved(app); setDraft(app); setLastSavedSnapshot(app); return true;
    } catch (error) { setError(error instanceof Error ? error.message : "Could not save App."); return false; }
    finally { setBusy(false); }
  }, [base, draft, saved, setLastSavedSnapshot]);
  useEffect(() => registerSaveHandler(save), [registerSaveHandler, save]);
  const draftReleaseNotes = useReleaseDraft({ kind: "app", resourceId: appId, url: `${base}/release-notes`,
    revision: saved?.composition_revision, list: releases.list });

  if (!draft || !saved) {
    return <div style={theme.style} className="flex h-full items-center justify-center bg-white/80 p-6">
      {loadError ? <p role="alert" className="max-w-xl rounded-lg border border-red-200 bg-red-50 p-4 text-pane-body text-red-800">{loadError}</p>
        : <p role="status" className="flex flex-col items-center gap-3 text-pane-body font-medium text-slate-500"><Loader2 aria-hidden="true" className="h-8 w-8 animate-spin text-[var(--entity-500)]" />Loading App…</p>}
    </div>;
  }

  const points = draft.composition_json.entry_points;
  const canSave = !busy && dirty;
  const working: WorkingCopySummary = { revision: saved.composition_revision, isDirty: dirty, isSaving: busy, isNew: false };
  const changeView = (next: AppView) => {
    setFocusComposer(false);
    setView(next);
  };
  const createRelease = async (changelog: string, releaseNotes: string) => {
    if (dirty || busy) return "Save your working changes before creating a release.";
    if (!saved.composition_json.entry_points.length) return "Add and save at least one entry point before creating a release.";
    try {
      const { release } = await appRequest<{ release: AppRelease }>(`${base}/releases`, { method: "POST", body: JSON.stringify({ expectedRevision: saved.composition_revision, changelog, releaseNotes }) });
      releases.rememberRelease(release);
      setReleaseId(release.id);
      return null;
    } catch (error) { return error instanceof Error ? error.message : "Could not publish."; }
  };
  const addPoint = () => {
    const first = options[0]; if (!first) return;
    const id = entryPointIdFor(first.name, points.map(point => point.id));
    setDraft({ ...draft, composition_json: { entry_points: [...points, { id, kind: first.kind, release_id: first.id }] } });
  };
  const optionValue = (option: ReleaseOption) => `${option.kind}:${option.id}`;
  const selectRelease = (index: number, value: string) => {
    const selected = options.find(option => optionValue(option) === value);
    if (!selected) return;
    const point = points[index];
    const current = options.find(option => option.kind === point.kind && option.id === point.release_id);
    // Changing version keeps the identifier; switching to a different resource names it after that resource.
    const sameResource = current?.kind === selected.kind && current.resource_id === selected.resource_id;
    changePoint(index, { kind: selected.kind, release_id: selected.id,
      ...(sameResource ? {} : { id: entryPointIdFor(selected.name, points.filter((_, i) => i !== index).map(other => other.id)) }) });
  };
  // Options list every release, so the newest release of the selected resource is known without another request.
  const newerRelease = (point: AppEntryPoint) => {
    const current = options.find(option => option.kind === point.kind && option.id === point.release_id);
    if (!current) return undefined;
    const latest = options.filter(option => option.kind === current.kind && option.resource_id === current.resource_id)
      .reduce((newest, option) => option.version > newest.version ? option : newest, current);
    return latest.version > current.version ? latest : undefined;
  };
  const skillOptions = options.filter(option => option.kind === "skill");
  const agentOptions = options.filter(option => option.kind === "agent");

  const status = busy ? <WorkstationSaveState tone="saving" label="Saving…" testId="app-editor-save-state" />
    : dirty ? <WorkstationSaveState tone="dirty" label="Unsaved changes" testId="app-editor-save-state" />
      : <WorkstationSaveState tone="saved" label={`Saved · rev ${saved.composition_revision}`} testId="app-editor-save-state" />;
  // The releases view shows the composer whenever no release is selected.
  const actions = view === "releases"
    ? releaseId && <button type="button" className={WORKSTATION_PRIMARY_BUTTON_CLASS}
      onClick={() => { setReleaseId(null); setFocusComposer(true); }}><Plus aria-hidden="true" />Create release</button>
    : <button type="button" className={WORKSTATION_PRIMARY_BUTTON_CLASS} onClick={() => void save()} disabled={!canSave}
      aria-keyshortcuts="Control+S Meta+S" title="Save working composition (⌘/Ctrl S)">
      {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Save aria-hidden="true" />}Save<span className="sr-only"> App</span>
    </button>;

  return <div style={theme.style} className="relative flex h-full min-h-0 w-full overflow-hidden bg-transparent">
    {modal}
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden border border-slate-200 bg-white" onKeyDown={event => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "s") return;
      if ((event.target as HTMLElement).closest('[role="dialog"]')) return;
      event.preventDefault();
      if (canSave) void save();
    }}>
      <WorkstationHeader
        name={draft.name} untitledLabel="Untitled App" description={draft.description} icon={<Boxes />}
        leading={<button type="button" aria-label="Back to Apps" title="Back to Apps" className={`${WORKSTATION_GHOST_BUTTON_CLASS} -ml-1.5 w-[30px] px-0`}
          onClick={() => { void confirmBeforeLeave(() => router.push(buildProjectHref(projectId, "apps"))); }}><ArrowLeft aria-hidden="true" /></button>}
        views={APP_VIEWS} viewsLabel="App views" testIdPrefix="app-editor" view={view} onViewChange={changeView} tabId={tabId} panelId={panelId}
        releaseCount={releases.list.status === "ready" ? releases.list.releases.length : null}
        context={null} list={releases.list} workingDetail={`Editable · ${workingRevisionText(working)}`}
        onSelectVersion={id => { setReleaseId(id); changeView("releases"); }} onRetryReleases={releases.reloadList}
        status={status} actions={actions} />
      {error && <p role="alert" className="shrink-0 border-b border-red-100 bg-red-50 px-3.5 py-1.5 text-pane-body font-semibold text-red-600">{error}</p>}

      <div role="tabpanel" id={panelId("composition")} aria-labelledby={tabId("composition")} hidden={view !== "composition"}
        className={view === "composition" ? "app-scrollbar min-h-0 flex-1 overflow-y-auto bg-white" : "hidden"}>
        <fieldset disabled={busy} aria-label="Working composition" className={`${CONFIG_PAGE_CLASS} min-w-0`}>
          <ConfigSection title="General" help="Names this App and describes what it offers.">
            <label className="block min-w-0"><span className={CONFIG_LABEL_CLASS}>App name</span>
              <input className={configControlClass()} value={draft.name} maxLength={200} placeholder="Untitled App" onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
            <label className="block min-w-0"><span className={CONFIG_LABEL_CLASS}>App description</span>
              <textarea rows={3} className={`${configControlClass({ multiline: true })} resize-y`} value={draft.description} placeholder="Describe what this App offers its callers."
                onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>
          </ConfigSection>

          <ConfigSection title="Entry points" help="Each entry point makes one exact Skill or Agent release callable.">
            {points.length > 0 && <ol className="m-0 grid list-none gap-3 p-0">
              {points.map((point, index) => { const newer = newerRelease(point); return <li key={index}>
                <fieldset className="min-w-0 rounded-[10px] border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)]">
                  <legend className="sr-only">Entry point {index + 1}</legend>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b border-slate-100 py-2 pl-3 pr-1.5">
                    <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-md border border-[var(--entity-100)] bg-[var(--entity-50)] text-[var(--entity-600)] [&_svg]:h-3.5 [&_svg]:w-3.5">
                      {point.kind === "agent" ? <Bot /> : <Network />}
                    </span>
                    <span className="min-w-0 truncate font-mono text-pane-meta font-semibold text-slate-900" title="Entry point identifier">{point.id}</span>
                    <span className="text-pane-meta text-slate-500">{point.kind === "agent" ? "Agent" : "Skill"}</span>
                    {newer && <span className={NEWER_CHIP_CLASS}>v{newer.version} available</span>}
                    {newer && <button type="button" className={`${WORKSTATION_SMALL_BUTTON_CLASS} ml-auto`} onClick={() => changePoint(index, { release_id: newer.id })}>
                      <ArrowUpCircle aria-hidden="true" />Update to v{newer.version}
                    </button>}
                    <button type="button" aria-label={`Remove entry point ${index + 1}`} className={`${WORKSTATION_GHOST_SMALL_BUTTON_CLASS} ${newer ? "" : "ml-auto"}`}
                      onClick={() => setDraft({ ...draft, composition_json: { entry_points: points.filter((_, i) => i !== index) } })}>Remove</button>
                  </div>
                  <div className="p-3">
                    <label className="block min-w-0"><span className={CONFIG_LABEL_CLASS}>Released resource</span>
                      <select className={configControlClass()} value={`${point.kind}:${point.release_id}`} onChange={event => selectRelease(index, event.target.value)}>
                        {skillOptions.length > 0 && <optgroup label="Skills">{skillOptions.map(option => <option key={optionValue(option)} value={optionValue(option)}>{option.name} · v{option.version}</option>)}</optgroup>}
                        {agentOptions.length > 0 && <optgroup label="Agents">{agentOptions.map(option => <option key={optionValue(option)} value={optionValue(option)}>{option.name} · v{option.version}</option>)}</optgroup>}
                      </select></label>
                  </div>
                </fieldset>
              </li>; })}
            </ol>}
            {!points.length && <p className="rounded-[10px] border border-slate-200 bg-slate-50 px-3.5 py-3 text-pane-body text-slate-600">This App has no callable resources yet.</p>}
            <button type="button" disabled={!options.length || points.length >= 100} onClick={addPoint}
              className="flex h-10 w-full items-center justify-center gap-1.5 rounded-[10px] border border-dashed border-slate-300 text-pane-body font-semibold text-slate-600 transition-colors hover:border-[var(--entity-300)] hover:bg-[var(--entity-50)] hover:text-[var(--entity-700)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-slate-300 disabled:hover:bg-transparent disabled:hover:text-slate-600">
              <Plus aria-hidden="true" className="h-4 w-4" />Add entry point
            </button>
            {!options.length && <p className={CONFIG_HELP_CLASS}>Create a Skill or Agent release before adding an entry point.</p>}
          </ConfigSection>
        </fieldset>
      </div>

      <div role="tabpanel" id={panelId("preview")} aria-labelledby={tabId("preview")} hidden={view !== "preview"}
        className={view === "preview" ? "app-scrollbar min-h-0 flex-1 overflow-y-auto bg-slate-50/60" : "hidden"}>
        <AppPreview key={saved.composition_revision} app={saved} options={options} disabled={dirty} onOpenComposition={() => changeView("composition")} />
      </div>

      <div role="tabpanel" id={panelId("releases")} aria-labelledby={tabId("releases")} hidden={view !== "releases"}
        className={view === "releases" ? "min-h-0 flex-1 overflow-hidden bg-white" : "hidden"}>
        {view === "releases" && <AppReleasesView app={saved} list={releases.list} selectedReleaseId={releaseId} detail={releases.detail} focusComposer={focusComposer} working={working}
          onSelect={id => { setReleaseId(id); setFocusComposer(false); }} onRetryList={releases.reloadList} onRetryDetail={releases.retryDetail}
          onSaveWorking={() => void save()} onCreate={createRelease} generate={draftReleaseNotes} />}
      </div>
    </div>
  </div>;
}

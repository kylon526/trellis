"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight, Bot, Check, ChevronRight, Copy, KeyRound, Network, TriangleAlert } from "lucide-react";
import type { ReleaseMetadata } from "@/src/features/authoring/releases/types";
import type { ReleaseDetailState, ReleaseListState } from "@/src/features/authoring/releases/ui/useResourceReleases";
import {
  latestRelease,
  ReleaseComposer,
  ReleaseContextPending,
  type GeneratedReleaseText,
  ReleaseInspector,
  ReleasesLayout,
  type WorkingCopySummary,
} from "@/src/features/authoring/releases/ui/ReleaseWorkbench";
import { SNAPSHOT_PRE_CLASS, SNAPSHOT_SUMMARY_CLASS } from "@/src/features/authoring/workspace/ui/SettingsForm";
import { WORKSTATION_GHOST_SMALL_BUTTON_CLASS, WORKSTATION_SMALL_BUTTON_CLASS } from "@/src/features/authoring/workspace/ui/WorkstationHeader";
import { buildProjectHref } from "@/src/features/platform";
import type { AppRecord, AppRelease } from "../types";
import { AppRetirementPanel, useAppReleaseLifecycle } from "./AppRetirementPanel";
import { useCopy } from "./useCopy";

export const APP_RELEASE_COMPOSER_ID = "app-release-composer";

function CopyButton({ value, label }: { value: string; label: string }) {
  const { state, copy } = useCopy(1500);
  return <button type="button" aria-label={label} title={label} className={`${WORKSTATION_GHOST_SMALL_BUTTON_CLASS} w-7 px-0`} onClick={() => copy(value)}>
    {state === "copied" ? <Check aria-hidden="true" className="text-emerald-600" /> : <Copy aria-hidden="true" />}
  </button>;
}

/** Release history beside the selected release, or the release composer for the working copy when none is selected. */
export function AppReleasesView({ app, list, selectedReleaseId, detail, focusComposer, working, onSelect, onRetryList, onRetryDetail, onSaveWorking, onCreate, generate }: {
  app: AppRecord; list: ReleaseListState; selectedReleaseId: string | null; detail: ReleaseDetailState<AppRelease & ReleaseMetadata> | null;
  focusComposer: boolean; working: WorkingCopySummary;
  onSelect: (releaseId: string | null) => void; onRetryList: () => void; onRetryDetail: () => void; onSaveWorking: () => void;
  onCreate: (changelog: string, releaseNotes: string) => Promise<string | null>;
  generate?: (signal: AbortSignal, options: { regenerate: boolean }) => Promise<GeneratedReleaseText>;
}) {
  const latestVersion = latestRelease(list.releases)?.version ?? 0;
  const hasEntryPoint = app.composition_json.entry_points.length > 0;

  let inspector: ReactNode;
  if (selectedReleaseId && detail?.status === "ready") {
    const selected = detail.release;
    const points = selected.manifest_json.entry_points;
    inspector = <ReleaseInspector release={selected} latestVersion={latestVersion}>
      <div className="mt-6 grid gap-6">
        <section aria-labelledby="app-release-endpoints">
          <h3 id="app-release-endpoints" className="text-pane-section font-[650] text-slate-900">Production endpoints</h3>
          <p className="mt-0.5 text-pane-meta text-slate-500">Each endpoint runs the frozen target for this version only.</p>
          <ul className="mt-2.5 divide-y divide-slate-100 overflow-hidden rounded-[9px] border border-slate-200">
            {points.map(point => {
              const url = `/api/apps/${app.id}/releases/v${selected.version}/${point.id}/run`;
              return <li key={point.id} className="flex items-center gap-2.5 bg-white py-1.5 pl-3 pr-1.5">
                <span className="rounded-[4px] bg-emerald-50 px-1.5 py-px font-mono text-pane-caption font-bold text-emerald-700">POST</span>
                <code className="min-w-0 flex-1 truncate font-mono text-pane-meta text-slate-800" title={url}>{url}</code>
                <span className="inline-flex shrink-0 items-center gap-1 text-pane-caption font-medium text-slate-500 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:text-[var(--entity-600)]">
                  {point.kind === "agent" ? <><Bot aria-hidden="true" />Agent</> : <><Network aria-hidden="true" />Skill</>}
                </span>
                <CopyButton value={url} label={`Copy ${point.id} endpoint`} />
              </li>;
            })}
          </ul>
        </section>
        <ReleaseAccess key={selected.id} app={app} release={selected} />
        <details className="group overflow-hidden rounded-[9px] border border-slate-200">
          <summary className={SNAPSHOT_SUMMARY_CLASS}>
            <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 text-slate-400 transition-transform group-open:rotate-90" />
            Frozen manifest <span className="font-normal text-slate-500">· read-only</span>
          </summary>
          <pre className={SNAPSHOT_PRE_CLASS}>{JSON.stringify(selected.manifest_json, null, 2)}</pre>
        </details>
      </div>
    </ReleaseInspector>;
  } else if (selectedReleaseId) {
    inspector = <ReleaseContextPending detail={detail} version={list.releases.find(release => release.id === selectedReleaseId)?.version}
      onRetry={onRetryDetail} onBack={() => onSelect(null)} />;
  } else {
    inspector = <>
      {!hasEntryPoint && <EmptyCompositionNotice />}
      <ReleaseComposer id={APP_RELEASE_COMPOSER_ID} resourceLabel="App" freezes="entry points and their pinned Skill and Agent releases"
        nextVersion={list.status === "ready" ? latestVersion + 1 : null} working={working} autoFocus={focusComposer}
        onSaveWorking={onSaveWorking} onCreate={onCreate} generate={hasEntryPoint ? generate : undefined} />
    </>;
  }

  return <section aria-label="App releases" className="h-full">
    <ReleasesLayout list={list} selectedReleaseId={selectedReleaseId} working={working}
      onSelect={onSelect} onRetryList={onRetryList}>{inspector}</ReleasesLayout>
  </section>;
}

/** Production keys are managed on the Keys page; retirement stays with the release. */
function ReleaseAccess({ app, release }: { app: AppRecord; release: AppRelease }) {
  const { lifecycle, error, reload, setLifecycle } = useAppReleaseLifecycle(app.project_id, app.id, release.id);
  return <>
    <section aria-labelledby="app-release-keys" className="flex flex-wrap items-center gap-3 rounded-[9px] border border-slate-200 p-3.5">
      <KeyRound aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--entity-500)]" />
      <div className="min-w-0 flex-1">
        <h3 id="app-release-keys" className="text-pane-section font-[650] text-slate-900">Production keys</h3>
        <p className="mt-0.5 text-pane-meta text-slate-500">Keys authorize calls to the permitted entry points of this version only. Issue and revoke them on the Keys page.</p>
      </div>
      <Link className={WORKSTATION_SMALL_BUTTON_CLASS} href={`${buildProjectHref(app.project_id, "keys")}?app=${app.id}&release=${release.id}`}>
        Manage keys for v{release.version}<ArrowRight aria-hidden="true" />
      </Link>
    </section>
    <AppRetirementPanel projectId={app.project_id} appId={app.id} releaseId={release.id} version={release.version}
      lifecycle={lifecycle} loadError={error} onReload={reload} onChange={setLifecycle} />
  </>;
}

function EmptyCompositionNotice() {
  return <p role="note" className="mb-4 flex max-w-[640px] items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-[9px] text-pane-meta text-amber-900">
    <TriangleAlert aria-hidden="true" className="mt-px h-3.5 w-3.5 shrink-0" />
    Add and save at least one entry point before creating a release.
  </p>;
}

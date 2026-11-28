"use client";

import React from "react";
import { ReleaseRelationships } from "../../releases/ui/ReleaseRelationships";
import { Settings2 } from "lucide-react";
import type { AgentRelease } from "../../releases/types";
import {
  FrozenSnapshotFrame,
  latestRelease,
  ReleaseComposer,
  ReleaseContextPending,
  ReleaseInspector,
  ReleasesLayout,
  type WorkingCopySummary,
} from "../../releases/ui/ReleaseWorkbench";
import type { ReleaseDetailState, ReleaseListState } from "../../releases/ui/useResourceReleases";
import type { DraftReleaseText } from "../../releases/ui/useReleaseDraft";
import { WORKSTATION_BUTTON_CLASS } from "../../workspace/ui/WorkstationHeader";
import { describeAdapter, PinnedSkillList } from "./FrozenAgentViews";

export const AGENT_RELEASE_COMPOSER_ID = "agent-release-composer";

function AgentSnapshotSummary({ release }: { release: AgentRelease }) {
  const snapshot = release.snapshot_json;
  return <div className="grid gap-4 px-3 py-3">
    <div>
      <h4 className="mb-1 text-pane-caption font-[650] text-slate-700">Behavior prompt</h4>
      <pre className="app-scrollbar max-h-60 overflow-auto whitespace-pre-wrap rounded-[7px] border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-pane-meta leading-relaxed text-slate-700">{snapshot.source.system_prompt || "No behavior prompt."}</pre>
    </div>
    <div>
      <h4 className="mb-1 text-pane-caption font-[650] text-slate-700">Model profiles</h4>
      <dl className="grid gap-1 text-pane-meta">
        {Object.entries(snapshot.model_profiles).map(([profile, model]) => <div key={profile} className="grid gap-x-3 sm:grid-cols-[110px_minmax(0,1fr)]">
          <dt className="font-medium text-slate-700">{profile} profile</dt>
          <dd className="min-w-0 break-words font-mono text-pane-meta text-slate-600">{describeAdapter(model.adapter)}</dd>
        </div>)}
      </dl>
    </div>
    <div>
      <h4 className="mb-1 text-pane-caption font-[650] text-slate-700">Pinned Skills</h4>
      <PinnedSkillList snapshot={snapshot} />
    </div>
  </div>;
}

/** Release history beside the selected release, or the release composer for the working copy when none is selected. */
export function AgentReleasesView({
  list, selectedReleaseId, detail, focusComposer, working, testHref,
  onSelect, onRetryList, onRetryDetail, onOpenConfiguration, onSaveWorking, onCreate, generate,
}: {
  list: ReleaseListState; selectedReleaseId: string | null; detail: ReleaseDetailState<AgentRelease> | null;
  focusComposer: boolean; working: WorkingCopySummary; testHref: (release: AgentRelease) => string;
  onSelect: (releaseId: string | null) => void; onRetryList: () => void; onRetryDetail: () => void;
  onOpenConfiguration: () => void; onSaveWorking: () => void;
  onCreate: (changelog: string, releaseNotes: string) => Promise<string | null>; generate?: DraftReleaseText;
}) {
  const latestVersion = latestRelease(list.releases)?.version ?? 0;
  const selectedVersion = list.releases.find(release => release.id === selectedReleaseId)?.version;
  const openConfiguration = <button type="button" className={WORKSTATION_BUTTON_CLASS} onClick={onOpenConfiguration}>
    <Settings2 aria-hidden="true" />Open configuration
  </button>;

  let inspector: React.ReactNode;
  if (selectedReleaseId) {
    if (detail?.status === "ready") {
      const release = detail.release;
      const model = release.snapshot_json.model_profiles.default.adapter;
      inspector = <ReleaseInspector release={release} latestVersion={latestVersion} testHref={testHref(release)} openAction={openConfiguration}>
        <FrozenSnapshotFrame summary={`${model.modelName} · Reasoning ${model.reasoning.effort}`}>
          <AgentSnapshotSummary release={release} />
        </FrozenSnapshotFrame>
        <ReleaseRelationships key={release.id} projectId={release.project_id} kind="agent" releaseId={release.id} />
      </ReleaseInspector>;
    } else {
      inspector = <ReleaseContextPending detail={detail} version={selectedVersion} onRetry={onRetryDetail} onBack={() => onSelect(null)} />;
    }
  } else {
    inspector = <ReleaseComposer id={AGENT_RELEASE_COMPOSER_ID} resourceLabel="Agent" freezes="behavior, model profiles and pinned Skill releases"
      nextVersion={list.status === "ready" ? latestVersion + 1 : null} working={working} autoFocus={focusComposer}
      onSaveWorking={onSaveWorking} onCreate={onCreate} generate={generate} />;
  }

  return <ReleasesLayout list={list} selectedReleaseId={selectedReleaseId} working={working}
    onSelect={onSelect} onRetryList={onRetryList}>{inspector}</ReleasesLayout>;
}

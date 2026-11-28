"use client";

import React from "react";
import { ReleaseRelationships } from "../../releases/ui/ReleaseRelationships";
import { Workflow } from "lucide-react";
import type { SkillRelease } from "../../releases/types";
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
import { FrozenSkillGraph } from "./FrozenSkillViews";

export const SKILL_RELEASE_COMPOSER_ID = "skill-release-composer";

/** Release history beside the selected release, or the release composer for the working copy when none is selected. */
export function SkillReleasesView({
  list, selectedReleaseId, detail, focusComposer, working, testHref,
  onSelect, onRetryList, onRetryDetail, onOpenGraph, onSaveWorking, onCreate, generate,
}: {
  list: ReleaseListState; selectedReleaseId: string | null; detail: ReleaseDetailState<SkillRelease> | null;
  focusComposer: boolean; working: WorkingCopySummary; testHref: (release: SkillRelease) => string;
  onSelect: (releaseId: string | null) => void; onRetryList: () => void; onRetryDetail: () => void;
  onOpenGraph: () => void; onSaveWorking: () => void;
  onCreate: (changelog: string, releaseNotes: string) => Promise<string | null>; generate?: DraftReleaseText;
}) {
  const latestVersion = latestRelease(list.releases)?.version ?? 0;
  const selectedVersion = list.releases.find(release => release.id === selectedReleaseId)?.version;
  const openGraph = <button type="button" className={WORKSTATION_BUTTON_CLASS} onClick={onOpenGraph}><Workflow aria-hidden="true" />Open graph</button>;

  let inspector: React.ReactNode;
  if (selectedReleaseId) {
    if (detail?.status === "ready") {
      const release = detail.release;
      const effective = release.execution_manifest_json.effective_models.skill;
      inspector = <ReleaseInspector release={release} latestVersion={latestVersion} testHref={testHref(release)} openAction={openGraph}>
        <FrozenSnapshotFrame summary={`${effective.modelName} · Reasoning ${effective.reasoning.effort}`}>
          <FrozenSkillGraph release={release} className="relative h-[28rem]" />
        </FrozenSnapshotFrame>
        <ReleaseRelationships key={release.id} projectId={release.project_id} kind="skill" releaseId={release.id} />
      </ReleaseInspector>;
    } else {
      inspector = <ReleaseContextPending detail={detail} version={selectedVersion} onRetry={onRetryDetail} onBack={() => onSelect(null)} />;
    }
  } else {
    inspector = <ReleaseComposer id={SKILL_RELEASE_COMPOSER_ID} resourceLabel="Skill" freezes="graph, configuration and connection contracts"
      nextVersion={list.status === "ready" ? latestVersion + 1 : null} working={working} autoFocus={focusComposer}
      onSaveWorking={onSaveWorking} onCreate={onCreate} generate={generate} />;
  }

  return <ReleasesLayout list={list} selectedReleaseId={selectedReleaseId} working={working}
    onSelect={onSelect} onRetryList={onRetryList}>{inspector}</ReleasesLayout>;
}

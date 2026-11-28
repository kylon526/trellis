"use client";

import React from "react";
import { ChevronRight } from "lucide-react";
import type { SkillRelease } from "../../releases/types";
import { capturedSkillConnections } from "../../releases/ui/releaseViewHelpers";
import { OrchestrationCanvas } from "../../canvas/ui/OrchestrationCanvas";
import {
  CONFIG_CHIP_CLASS,
  CONFIG_LABEL_CLASS,
  CONFIG_PAGE_CLASS,
  ConfigSection,
  configControlClass,
  durationHint,
  rawValue,
  ReadOnlyField,
  SNAPSHOT_PRE_CLASS,
  SNAPSHOT_SUMMARY_CLASS,
} from "../../workspace/ui/SettingsForm";

export function FrozenSkillGraph({ release, className = "absolute inset-0" }: { release: SkillRelease; className?: string }) {
  const { servers, actions } = capturedSkillConnections(release);
  return <div className={className} aria-label={`Read-only Skill graph v${release.version}`} data-testid="skill-editor-release-canvas">
    <OrchestrationCanvas key={release.id} initialData={release.source_json.orchestration}
      skillModel={release.source_json.model} availableServers={servers} capturedMcpTools={actions}
      readOnly fitViewOnMount fitViewMaxZoom={1} />
  </div>;
}

/**
 * Displays the saved source and execution snapshot captured by the release.
 * Values are shown as stored and are not normalized through the current model registry.
 */
export function FrozenSkillConfiguration({ release }: { release: SkillRelease }) {
  const source = release.source_json;
  const effective = release.execution_manifest_json.effective_models.skill;
  const persistence = source.persistence;
  const descriptionId = React.useId();
  const promptId = React.useId();
  return <div className="app-scrollbar h-full overflow-y-auto">
    <form aria-label={`Configuration v${release.version} (read-only)`} onSubmit={event => event.preventDefault()} className={CONFIG_PAGE_CLASS}>
      <ConfigSection title="General" help="The title and description Agents read in this release.">
        <ReadOnlyField label="Skill Title" value={source.name || "Untitled Skill"} />
        <div>
          <label htmlFor={descriptionId} className={CONFIG_LABEL_CLASS}>Skill Description</label>
          <textarea id={descriptionId} readOnly rows={4} value={source.description || ""} placeholder="No description set."
            className={`${configControlClass({ multiline: true, readOnly: true })} min-h-[96px] resize-none`} />
        </div>
        <div>
          <span className={CONFIG_LABEL_CLASS}>Tags</span>
          {source.tags?.length
            ? <ul aria-label="Released tags" className="flex min-h-[34px] flex-wrap items-center gap-1.5 rounded-[7px] border border-slate-200 bg-slate-50 px-1.5 py-[5px]">
              {source.tags.map(tag => <li key={tag} className={CONFIG_CHIP_CLASS}>{tag}</li>)}
            </ul>
            : <p className="text-pane-body text-slate-500">No tags.</p>}
        </div>
      </ConfigSection>
      <ConfigSection title="Model configuration" help="The saved model selection and the effective model options captured for execution.">
        <div className="grid gap-4 md:grid-cols-2">
          <ReadOnlyField label="Model" value={rawValue(source.model?.model_name)} mono />
          <ReadOnlyField label="Reasoning level" value={rawValue(source.model?.reasoning_effort)} mono />
          <ReadOnlyField label="Temperature" value={rawValue(source.model?.temperature)} mono />
          <ReadOnlyField label="Max tokens" value={rawValue(source.model?.max_tokens)} mono />
        </div>
        <ReadOnlyField label="Effective execution model"
          value={`${effective.provider} · ${effective.modelName} · reasoning ${effective.reasoning.effort}${effective.maxTokens ? ` · max ${effective.maxTokens} tokens` : ""}`} mono />
      </ConfigSection>
      <ConfigSection title="Persistence" help="Thread and store retention captured with this release.">
        <div className="grid gap-4 md:grid-cols-2">
          <ReadOnlyField label="Checkpointer" value={rawValue(persistence?.checkpointer)} mono />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <ReadOnlyField label="Thread TTL" hint="(seconds)" value={rawValue(persistence?.ttl_seconds)} help={durationHint(persistence?.ttl_seconds)} mono />
          <ReadOnlyField label="Store TTL" hint="(seconds)" value={rawValue(persistence?.store_ttl)} help={durationHint(persistence?.store_ttl)} mono />
        </div>
      </ConfigSection>
      <ConfigSection title="Snapshot" help="Stored instructions and the complete source and execution snapshot.">
        <div>
          <label htmlFor={promptId} className={CONFIG_LABEL_CLASS}>Stored instructions</label>
          <textarea id={promptId} readOnly rows={3} value={source.system_prompt || ""} placeholder="No stored instructions."
            className={`${configControlClass({ multiline: true, readOnly: true })} resize-y`} />
        </div>
        <details className="group rounded-[7px] border border-slate-200">
          <summary className={SNAPSHOT_SUMMARY_CLASS}>
            <ChevronRight aria-hidden="true" className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-90" />
            Source and execution snapshot
          </summary>
          <pre className={SNAPSHOT_PRE_CLASS}>{JSON.stringify({ source, execution: release.execution_manifest_json }, null, 2)}</pre>
        </details>
      </ConfigSection>
    </form>
  </div>;
}

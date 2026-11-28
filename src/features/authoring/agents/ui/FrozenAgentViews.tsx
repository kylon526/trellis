"use client";

import React from "react";
import { ChevronRight } from "lucide-react";
import type { AgentRelease, AgentReleaseSnapshot, FrozenModelAdapter } from "../../releases/types";
import {
  CONFIG_CHIP_CLASS,
  CONFIG_LABEL_CLASS,
  CONFIG_PAGE_CLASS,
  ConfigSection,
  configControlClass,
  rawValue,
  ReadOnlyField,
  SNAPSHOT_PRE_CLASS,
  SNAPSHOT_SUMMARY_CLASS,
} from "../../workspace/ui/SettingsForm";

const PROFILE_LABELS: Record<keyof AgentReleaseSnapshot["model_profiles"], string> = {
  default: "Default profile",
  fast: "Fast profile",
  reasoning: "Reasoning profile",
};

export function describeAdapter(adapter: FrozenModelAdapter) {
  return `${adapter.provider} · ${adapter.modelName} · reasoning ${adapter.reasoning.effort}${adapter.maxTokens ? ` · max ${adapter.maxTokens} tokens` : ""}`;
}

/** Pinned Skill releases in snapshot order, labeled with their captured tool names. */
export function pinnedSkills(snapshot: AgentReleaseSnapshot) {
  return [...snapshot.skill_bindings]
    .sort((left, right) => left.ordinal - right.ordinal)
    .map(binding => ({
      ...binding,
      name: snapshot.skill_tools.find(tool => tool.skill_id === binding.skill_id)?.name || binding.skill_id,
    }));
}

export function PinnedSkillList({ snapshot }: { snapshot: AgentReleaseSnapshot }) {
  const skills = pinnedSkills(snapshot);
  if (!skills.length) return <p className="text-pane-body text-slate-500">No Skills attached to this release.</p>;
  return <ul aria-label="Pinned Skills" className="grid gap-1.5">
    {skills.map(skill => <li key={skill.skill_id} className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-[7px] border border-slate-200 bg-slate-50 px-2.5 py-[7px]">
      <span className="min-w-0 truncate text-pane-body font-medium text-slate-900">{skill.name}</span>
      <code title="Pinned Skill release ID" className="min-w-0 break-all font-mono text-pane-caption text-slate-500">{skill.skill_release_id}</code>
    </li>)}
  </ul>;
}

/**
 * Displays the Agent source and execution snapshot captured by the release.
 * Values are shown as stored and are not normalized through the current model registry.
 */
export function FrozenAgentConfiguration({ release }: { release: AgentRelease }) {
  const snapshot = release.snapshot_json;
  const source = snapshot.source;
  const descriptionId = React.useId();
  const promptId = React.useId();
  return <div className="app-scrollbar h-full overflow-y-auto">
    <form aria-label={`Configuration v${release.version} (read-only)`} onSubmit={event => event.preventDefault()} className={CONFIG_PAGE_CLASS}>
      <ConfigSection title="General" help="The name and description saved in this release.">
        <ReadOnlyField label="Agent Name" value={source.name || "Untitled Agent"} />
        <div>
          <label htmlFor={descriptionId} className={CONFIG_LABEL_CLASS}>Agent Description</label>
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
      <ConfigSection title="Skills" help="Each attached Skill is pinned to the exact release captured here.">
        <PinnedSkillList snapshot={snapshot} />
      </ConfigSection>
      <ConfigSection title="Behavior" help="How this release reasons about a request and uses its Skills.">
        <div>
          <label htmlFor={promptId} className={CONFIG_LABEL_CLASS}>Behavior Prompt</label>
          <textarea id={promptId} readOnly rows={8} value={source.system_prompt || ""} placeholder="No behavior prompt."
            className={`${configControlClass({ multiline: true, readOnly: true, mono: true })} resize-y`} />
        </div>
      </ConfigSection>
      <ConfigSection title="Model" help="The saved model selection and the effective model profiles captured for execution.">
        <div className="grid gap-4 md:grid-cols-2">
          <ReadOnlyField label="Agent model" value={source.model ? rawValue(source.model.model_name) : "Shared Agent default"} mono />
          <ReadOnlyField label="Reasoning level" value={source.model ? rawValue(source.model.reasoning_effort) : "Shared Agent default"} mono />
        </div>
        {(Object.keys(PROFILE_LABELS) as Array<keyof typeof PROFILE_LABELS>).map(profile => snapshot.model_profiles[profile] &&
          <ReadOnlyField key={profile} label={PROFILE_LABELS[profile]} value={describeAdapter(snapshot.model_profiles[profile].adapter)} mono />)}
      </ConfigSection>
      <ConfigSection title="Snapshot" help="The complete Agent snapshot used for execution.">
        <details className="group rounded-[7px] border border-slate-200">
          <summary className={SNAPSHOT_SUMMARY_CLASS}>
            <ChevronRight aria-hidden="true" className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-90" />
            Complete Agent snapshot
          </summary>
          <pre className={SNAPSHOT_PRE_CLASS}>{JSON.stringify(snapshot, null, 2)}</pre>
        </details>
      </ConfigSection>
    </form>
  </div>;
}

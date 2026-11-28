"use client";

import type { SkillReleaseBinding } from "@/src/features/authoring";

import { useEffect, useId, useState } from "react";
import { Network, RefreshCw, X } from "lucide-react";
import { filterResources, getResourceTags } from "@/src/features/resources/catalog";
import { CatalogFilters, TagBadges } from "@/src/features/resources/ui";
import { STATUS_CHIP_CLASS } from "../../releases/ui/ReleaseWorkbench";
import { ConfigSection } from "../../workspace/ui/SettingsForm";
import { WORKSTATION_GHOST_SMALL_BUTTON_CLASS, WORKSTATION_SMALL_BUTTON_CLASS } from "../../workspace/ui/WorkstationHeader";

interface ProjectSkill {
  id: string;
  name: string;
  description: string | null;
  tags?: string[];
}

/** Skill releases as listed by the releases API, newest version first. */
type ReleaseOption = { id: string; version: number };

function isProjectSkill(value: unknown): value is ProjectSkill {
  if (!value || typeof value !== "object") return false;
  return "id" in value && typeof value.id === "string" &&
    "name" in value && typeof value.name === "string" &&
    "description" in value && (value.description === null || typeof value.description === "string") &&
    (!("tags" in value) || (Array.isArray(value.tags) && value.tags.every(tag => typeof tag === "string")));
}

const PANEL_CLASS = "overflow-hidden rounded-[9px] border border-slate-200 bg-white";
const PANEL_HEADER_CLASS = "mb-[5px] flex flex-wrap items-center gap-x-2 gap-y-1";
const PANEL_TITLE_CLASS = "text-pane-meta font-semibold text-slate-700";
const PANEL_MESSAGE_CLASS = "px-3 py-3 text-pane-body text-slate-500";
const ALERT_CLASS = "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-pane-meta";
const RELEASE_SELECT_CLASS = "h-7 w-full min-w-0 rounded-[6px] border border-slate-300 bg-white px-2 text-pane-meta text-slate-900 transition-[border-color,box-shadow] hover:border-slate-400 focus:border-slate-500 focus:outline-none focus:ring-3 focus:ring-slate-200 disabled:cursor-default disabled:bg-slate-50 disabled:text-slate-500 sm:w-44";

export function AgentSkillPicker({ projectId, selectedSkillIds, onChange, selectedReleases, onReleasesChange }: {
  projectId: string;
  selectedSkillIds: string[];
  onChange: (ids: string[]) => void;
  selectedReleases: SkillReleaseBinding[];
  onReleasesChange: (bindings: SkillReleaseBinding[]) => void;
}) {
  const [skills, setSkills] = useState<ProjectSkill[]>([]);
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [releaseOptions, setReleaseOptions] = useState<Record<string, ReleaseOption[]>>({});
  const [releaseError, setReleaseError] = useState(false);
  const [releaseLoading, setReleaseLoading] = useState(false);
  const attachedTitleId = useId();
  const catalogTitleId = useId();

  useEffect(() => {
    const controller = new AbortController();
    async function loadReleases() {
      setReleaseLoading(true); setReleaseError(false);
      try {
        const entries = await Promise.all(selectedSkillIds.map(async id => {
          const response = await fetch(`/api/projects/${projectId}/skills/${id}/releases`, { signal: controller.signal });
          const payload = await response.json();
          if (!response.ok || !Array.isArray(payload.releases)) throw new Error("Could not load Skill releases");
          return [id, payload.releases] as const;
        }));
        if (!controller.signal.aborted) setReleaseOptions(Object.fromEntries(entries));
      } catch {
        if (!controller.signal.aborted) setReleaseError(true);
      } finally { if (!controller.signal.aborted) setReleaseLoading(false); }
    }
    void loadReleases();
    return () => controller.abort();
  }, [projectId, selectedSkillIds, reloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    async function loadSkills() {
      setIsLoading(true);
      setError(null);
      try {
        const response = await fetch(`/api/skills?projectId=${projectId}`, { signal: controller.signal });
        const payload = await response.json();
        if (!response.ok || !Array.isArray(payload?.skills) || !payload.skills.every(isProjectSkill)) {
          throw new Error("Could not load project Skills. Your selection has been kept.");
        }
        if (!controller.signal.aborted) setSkills(payload.skills);
      } catch {
        if (!controller.signal.aborted) {
          setError("Could not load project Skills. Your selection has been kept.");
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }
    void loadSkills();
    return () => controller.abort();
  }, [projectId, reloadKey]);

  const matchingSkills = filterResources(skills, query, tag);
  const skillById = new Map(skills.map(skill => [skill.id, skill]));
  const catalogReady = !isLoading && !error;
  const unavailableIds = catalogReady ? selectedSkillIds.filter(id => !skillById.has(id)) : [];
  const pinnedReleaseId = (id: string) => selectedReleases.find(binding => binding.skill_id === id)?.skill_release_id || "";
  const releasesReady = !releaseLoading && !releaseError;
  const unpinnedCount = releasesReady
    ? selectedSkillIds.filter(id => !unavailableIds.includes(id) && !pinnedReleaseId(id)).length
    : 0;

  const removeSkill = (id: string) => onChange(selectedSkillIds.filter(selected => selected !== id));
  const pinRelease = (id: string, releaseId: string) => onReleasesChange([
    ...selectedReleases.filter(binding => binding.skill_id !== id),
    ...(releaseId ? [{ skill_id: id, skill_release_id: releaseId }] : []),
  ]);

  return (
    <ConfigSection title="Skills" help="Choose the Skills this Agent can use.">
      <section aria-labelledby={attachedTitleId} className="min-w-0">
        <div className={PANEL_HEADER_CLASS}>
          <h4 id={attachedTitleId} className={PANEL_TITLE_CLASS}>Attached Skills</h4>
          <span className={`${STATUS_CHIP_CLASS} border-slate-200 bg-white text-slate-600`}>{selectedSkillIds.length}</span>
          {unpinnedCount > 0 && (
            <span className="ml-auto text-pane-caption font-medium text-amber-700">
              {unpinnedCount} need{unpinnedCount === 1 ? "s" : ""} a release
            </span>
          )}
        </div>
        {selectedSkillIds.length === 0 ? (
          <p className="rounded-[9px] border border-dashed border-slate-300 px-3 py-3 text-pane-body text-slate-500">No Skills attached. Choose Skills from this project below.</p>
        ) : (
          <ul aria-label="Selected Skills" className={`${PANEL_CLASS} m-0 list-none divide-y divide-slate-100 p-0`}>
            {selectedSkillIds.map(id => {
              const skill = skillById.get(id);
              const isUnavailable = unavailableIds.includes(id);
              const label = skill?.name || `Skill ${id}`;
              const options = releaseOptions[id] || [];
              const pinned = pinnedReleaseId(id);
              const pinnedVersion = options.find(release => release.id === pinned)?.version;
              const latest = options[0];
              return (
                <li key={id} className={`flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 pl-3 pr-2 ${isUnavailable ? "bg-amber-50/50" : ""}`}>
                  <span aria-hidden="true" className={`grid h-7 w-7 shrink-0 place-items-center rounded-[7px] border ${isUnavailable ? "border-amber-200 bg-white text-amber-600" : "border-[var(--entity-200)] bg-[var(--entity-50)] text-[var(--entity-600)]"}`}>
                    <Network className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className={`min-w-0 break-words text-pane-body font-semibold ${isUnavailable ? "text-slate-600" : "text-slate-900"}`}>{label}</span>
                      {isUnavailable && <span className={`${STATUS_CHIP_CLASS} border-amber-200 bg-white text-amber-700`}>Unavailable</span>}
                      {!isUnavailable && releasesReady && !pinned && options.length > 0 && (
                        <span className={`${STATUS_CHIP_CLASS} border-amber-200 bg-amber-50 text-amber-700`}>Release required</span>
                      )}
                      {!isUnavailable && releasesReady && pinnedVersion !== undefined && latest && latest.version > pinnedVersion && (
                        <span className={`${STATUS_CHIP_CLASS} border-slate-200 bg-white text-slate-600`}>Version {latest.version} available</span>
                      )}
                    </p>
                    {skill?.description && (
                      <p className="mt-0.5 line-clamp-1 break-words text-pane-meta text-slate-500" title={skill.description}>{skill.description}</p>
                    )}
                    {!isUnavailable && releasesReady && options.length === 0 && (
                      <p className="mt-0.5 text-pane-meta text-slate-500">No releases yet. Release this Skill before releasing the Agent.</p>
                    )}
                  </div>
                  <div className="flex w-full shrink-0 items-center gap-1 sm:w-auto">
                    {!isUnavailable && (
                      <>
                        <label className="sr-only" htmlFor={`skill-release-${id}`}>Release for {label}</label>
                        <select id={`skill-release-${id}`} className={RELEASE_SELECT_CLASS}
                          disabled={releaseLoading || releaseError || (options.length === 0 && !pinned)}
                          value={pinned}
                          onChange={event => pinRelease(id, event.target.value)}>
                          <option value="">{releaseLoading ? "Loading releases…" : "Choose release"}</option>
                          {pinned && !options.some(release => release.id === pinned)
                            && <option value={pinned}>Selected version (unavailable)</option>}
                          {options.map((release, index) => (
                            <option key={release.id} value={release.id}>Version {release.version}{index === 0 ? " (latest)" : ""}</option>
                          ))}
                        </select>
                      </>
                    )}
                    <button type="button" aria-label={`Remove skill ${label}`} title="Remove" onClick={() => removeSkill(id)}
                      className={`${WORKSTATION_GHOST_SMALL_BUTTON_CLASS} ml-auto w-7 shrink-0 justify-center px-0 hover:bg-red-50 hover:text-red-700`}>
                      <X aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {unavailableIds.length > 0 ? (
        <p role="alert" className={`${ALERT_CLASS} border-amber-200 bg-amber-50 text-amber-800`}>
          {unavailableIds.length} selected Skill{unavailableIds.length === 1 ? " is" : "s are"} no longer available in this project. Remove the unavailable selection before saving.
        </p>
      ) : null}
      {releaseError && (
        <div role="alert" className={`${ALERT_CLASS} border-red-200 bg-red-50 text-red-800`}>
          <span>Could not load released versions. Your selected pins have been kept.</span>
          <button type="button" className={WORKSTATION_SMALL_BUTTON_CLASS} onClick={() => setReloadKey(key => key + 1)}>
            <RefreshCw aria-hidden="true" />Retry loading releases
          </button>
        </div>
      )}

      <section aria-labelledby={catalogTitleId} className="min-w-0">
        <div className={PANEL_HEADER_CLASS}>
          <h4 id={catalogTitleId} className={PANEL_TITLE_CLASS}>Add from this project</h4>
        </div>
        <div className={PANEL_CLASS}>
          {catalogReady && skills.length > 0 && (
            <CatalogFilters appearance="toolbar" resourceLabel="Skills" searchLabel="Search project Skills" query={query} tag={tag}
              tags={getResourceTags(skills)} onQueryChange={setQuery} onTagChange={setTag} onClear={() => { setQuery(""); setTag(""); }} />
          )}
          {isLoading ? (
            <p role="status" className={PANEL_MESSAGE_CLASS}>Loading project Skills…</p>
          ) : error ? (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-3">
              <p role="alert" className="text-pane-body text-red-700">{error}</p>
              <button type="button" className={WORKSTATION_SMALL_BUTTON_CLASS} onClick={() => setReloadKey(value => value + 1)}>
                <RefreshCw aria-hidden="true" />Retry loading Skills
              </button>
            </div>
          ) : skills.length === 0 ? (
            <p role="status" className={PANEL_MESSAGE_CLASS}>No Skills in this project. Create one in the Skills catalog.</p>
          ) : matchingSkills.length === 0 ? (
            <p role="status" className={PANEL_MESSAGE_CLASS}>No Skills match your search. Clear filters to see all project Skills.</p>
          ) : (
            <fieldset className="min-w-0">
              <legend className="sr-only">Available project Skills</legend>
              <div className="app-scrollbar max-h-80 divide-y divide-slate-100 overflow-y-auto">
                {matchingSkills.map(skill => (
                  <label key={skill.id}
                    className="flex cursor-pointer items-start gap-3 px-3 py-2.5 transition-colors hover:bg-slate-50 has-[:checked]:bg-[var(--entity-50)]">
                    <input type="checkbox" checked={selectedSkillIds.includes(skill.id)} aria-label={skill.name}
                      aria-describedby={`skill-description-${skill.id}`}
                      onChange={event => event.target.checked
                        ? onChange([...new Set([...selectedSkillIds, skill.id])])
                        : removeSkill(skill.id)}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--entity-600)]" />
                    <div className="min-w-0 flex-1">
                      <span className="block break-words text-pane-body font-[650] text-slate-900">{skill.name}</span>
                      <span id={`skill-description-${skill.id}`} className="block break-words text-pane-meta leading-normal text-slate-500">
                        {skill.description || "No description set."}
                      </span>
                      <TagBadges tags={skill.tags} />
                    </div>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      </section>
    </ConfigSection>
  );
}

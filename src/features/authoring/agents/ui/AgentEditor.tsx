"use client";

import Link from "next/link";
import React, { useCallback, useId, useLayoutEffect, useRef, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Bot, ChevronRight, Loader2, Play, Plus, Save, Sparkles } from "lucide-react";
import { buildProjectHref, useProject } from "@/src/features/platform";
import type { UnsavedChangesGuard } from "../../workspace/useUnsavedChangesGuard";
import { AgentSkillPicker } from "./AgentSkillPicker";
import { TagEditor } from "@/src/features/resources/ui";
import { openDraftPlayground } from "@/src/features/execution/sandbox";
import { resolveAgentModel, type AgentConfig } from "@/src/features/authoring";
import { REASONING_EFFORT_OPTIONS } from "@/src/features/authoring/model-config";
import { getSupportedModel } from "@/src/features/authoring/model-registry";
import { ModelConfigSelector } from "@/src/features/authoring/ui/ModelConfigSelector";
import { useToast } from "@/src/components/layout/Toast";
import { WORKSPACE_ENTITY_THEME } from "@/src/features/authoring/workspace/ui/workspaceEntityTheme";
import type { AgentRelease } from "../../releases/types";
import { releaseMessage, releasePlaygroundHref } from "../../releases/ui/releaseViewHelpers";
import { ReadOnlyReleaseBanner, ReleaseContextPending, workingRevisionText } from "../../releases/ui/ReleaseWorkbench";
import { useResourceReleases } from "../../releases/ui/useResourceReleases";
import { useReleaseDraft } from "../../releases/ui/useReleaseDraft";
import {
  WorkstationHeader,
  WorkstationSaveState,
  WORKSTATION_BUTTON_CLASS,
  WORKSTATION_GHOST_BUTTON_CLASS,
  WORKSTATION_GHOST_SMALL_BUTTON_CLASS,
  WORKSTATION_PRIMARY_BUTTON_CLASS,
  type SaveStateTone,
  type WorkstationViewOption,
} from "../../workspace/ui/WorkstationHeader";
import {
  CONFIG_HELP_CLASS,
  CONFIG_LABEL_CLASS,
  CONFIG_PAGE_CLASS,
  ConfigSection,
  configControlClass,
  resizeTextareaToContent,
} from "../../workspace/ui/SettingsForm";
import { FrozenAgentConfiguration } from "./FrozenAgentViews";
import { AgentReleasesView } from "./AgentReleasesView";

interface AgentEditorProps {
  id: string;
}

type AgentEditorSession = Pick<UnsavedChangesGuard<AgentConfig>,
  "markDirty" | "resetDirty" | "restoreDraft" | "setLastSavedSnapshot" | "registerSaveHandler" | "saveDraft" | "isDirty"
>;

type AgentView = "configuration" | "releases";

const AGENT_VIEWS: Array<WorkstationViewOption<AgentView>> = [
  { id: "configuration", label: "Configuration" },
  { id: "releases", label: "Releases" },
];

function AgentSaveState({ tone, label }: { tone: SaveStateTone; label: string }) {
  return <WorkstationSaveState tone={tone} label={label} testId="agent-editor-save-state" />;
}

export function AgentEditor({ id, session, onBack }: AgentEditorProps & {
  session: AgentEditorSession;
  /** Leaves the editor through the unsaved-changes guard. */
  onBack?: () => void;
}) {
  const { currentProject } = useProject();
  const router = useRouter();
  const search = useSearchParams();
  const [view, setView] = useState<AgentView>(() => search.get("view") === "releases" ? "releases" : "configuration");
  // A selected release is page-wide context: Configuration shows that frozen version.
  const [releaseId, setReleaseId] = useState<string | null>(() => search.get("release") || null);
  const [focusReleaseComposer, setFocusReleaseComposer] = useState(false);
  const panelBaseId = useId();
  const tabId = (target: AgentView) => `${panelBaseId}-tab-${target}`;
  const panelId = (target: AgentView) => `${panelBaseId}-panel-${target}`;
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const advancedId = useId();
  const advancedSummaryId = useId();
  const nameErrorId = useId();
  const {
    markDirty,
    resetDirty,
    restoreDraft,
    setLastSavedSnapshot,
    registerSaveHandler,
    saveDraft,
    isDirty,
  } = session;
  const { addToast } = useToast();
  const theme = WORKSPACE_ENTITY_THEME.agent;

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isGeneratingDescription, setIsGeneratingDescription] =
    useState(false);

  const [formData, setFormData] = useState<AgentConfig>({
    id,
    project_id: currentProject?.id || "",
    name: "",
    description: "",
    system_prompt: "",
    skills: [],
    tags: [],
  });

  const projectId = currentProject?.id || "";
  const releases = useResourceReleases({
    kind: "agent",
    projectId,
    resourceId: id,
    enabled: !isLoading && !loadError,
    selectedReleaseId: releaseId,
  });
  const draftReleaseNotes = useReleaseDraft({ kind: "agent", resourceId: id,
    url: projectId && id ? `/api/projects/${projectId}/agents/${id}/release-notes` : null,
    revision: formData.draft_revision, list: releases.list });
  const isReadOnlyView = releaseId !== null && view !== "releases";
  const descriptionTextareaRef = useRef<HTMLTextAreaElement>(null);
  const systemPromptTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Grow both fields to fit their text once the Configuration view is visible; hidden views measure zero.
  useLayoutEffect(() => {
    if (view !== "configuration" || isReadOnlyView) return;
    for (const textarea of [descriptionTextareaRef.current, systemPromptTextareaRef.current]) {
      if (textarea) resizeTextareaToContent(textarea);
    }
  }, [view, isReadOnlyView, formData.description, formData.system_prompt]);
  const contextRelease = releaseId !== null && releases.detail?.status === "ready" ? releases.detail.release : null;
  const contextVersion = contextRelease?.version
    ?? releases.list.releases.find((release) => release.id === releaseId)?.version;

  useEffect(() => {
    let cancelled = false;
    async function fetchAgent() {
      if (!currentProject?.id) return;
      setIsLoading(true);
      setLoadError(null);
      try {
        const res = await fetch(
          `/api/agents/${id}?projectId=${currentProject.id}`
        );
        if (!res.ok) throw new Error("Failed to fetch agent");
        const data = await res.json();
        if (cancelled) return;
        if (!data.agent) throw new Error("Agent not found");

        if (data.agent) {
          const savedSnapshot = {
            id: data.agent.id || id,
            project_id: data.agent.project_id || currentProject.id,
            name: data.agent.name || "",
            description: data.agent.description || "",
            tags: data.agent.tags || [],
            system_prompt: data.agent.system_prompt || "",
            skills: [...new Set<string>(data.agent.skills || [])],
            model: data.agent.model ?? null,
            skill_releases: data.agent.skill_releases ?? [],
            draft_revision: data.agent.draft_revision,
          };
          setLastSavedSnapshot(savedSnapshot);
          const draft = restoreDraft();
          const restoredDraft = draft?.id === id ? {
            ...draft, tags: draft.tags ?? savedSnapshot.tags,
            model: draft.model === undefined ? savedSnapshot.model : draft.model,
            skill_releases: draft.skill_releases ?? savedSnapshot.skill_releases,
            draft_revision: savedSnapshot.draft_revision,
          } : null;
          setFormData(restoredDraft || savedSnapshot);
          if (restoredDraft) {
            markDirty(restoredDraft);
          }
        }
      } catch (error) {
        if (cancelled) return;
        console.error(error);
        setLoadError("Failed to load agent.");
        addToast("Failed to load agent", "error");
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    fetchAgent();
    return () => { cancelled = true; };
  }, [
    id,
    currentProject?.id,
    addToast,
    markDirty,
    restoreDraft,
    setLastSavedSnapshot,
  ]);

  const updateForm = (next: AgentConfig) => {
    setFormData(next);
    markDirty(next);
  };

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => updateForm({ ...formData, [e.target.name]: e.target.value });

  const handleSkillsChange = (skills: string[]) => updateForm({
    ...formData, skills, skill_releases: (formData.skill_releases ?? []).filter(binding => skills.includes(binding.skill_id)),
  });

  const handleSave = useCallback(async () => {
    if (!currentProject?.id || isSaving) return false;
    if (isGeneratingDescription) {
      setSaveError("Wait for description generation to finish before saving.");
      return false;
    }
    if (!formData.name.trim()) {
      setSaveError("Enter an Agent name before saving.");
      return false;
    }

    setIsSaving(true);
    setSaveError(null);
    try {
      const response = await fetch(`/api/agents/${id}?projectId=${currentProject.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.name.trim(),
          description: formData.description,
          system_prompt: formData.system_prompt,
          skills: formData.skills,
          tags: formData.tags,
          model: formData.model ?? null,
          skill_releases: formData.skill_releases ?? [],
        }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.agent) {
        throw new Error(payload.error || "Failed to save agent.");
      }
      const saved: AgentConfig = {
        id,
        project_id: currentProject.id,
        name: payload.agent.name,
        description: payload.agent.description || "",
        system_prompt: payload.agent.system_prompt || "",
        skills: payload.agent.skills || [],
        tags: payload.agent.tags || [],
        model: payload.agent.model ?? null,
        skill_releases: payload.agent.skill_releases ?? [],
        draft_revision: payload.agent.draft_revision,
      };
      setFormData(saved);
      resetDirty(saved);
      addToast("Agent saved", "success");
      return true;
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Failed to save agent.");
      return false;
    } finally {
      setIsSaving(false);
    }
  }, [addToast, currentProject?.id, formData, id, isGeneratingDescription, isSaving, resetDirty]);

  const handleGenerateDescription = async () => {
    if (isGeneratingDescription) return;

    setIsGeneratingDescription(true);
    try {
      const response = await fetch("/api/agents/generate-description", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.name,
          description: formData.description,
          system_prompt: formData.system_prompt,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        description?: unknown;
        error?: unknown;
      } | null;

      if (!response.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Failed to generate an agent description."
        );
      }

      const description =
        typeof payload?.description === "string"
          ? payload.description.trim()
          : "";
      if (!description) {
        throw new Error("The generated agent description was empty.");
      }

      setFormData((currentFormData) => {
        const nextFormData = { ...currentFormData, description };
        markDirty(nextFormData);
        return nextFormData;
      });
      addToast("Agent description generated", "success");
    } catch (error: unknown) {
      console.error(error);
      addToast(
        error instanceof Error
          ? error.message
          : "Failed to generate an agent description.",
        "error"
      );
    } finally {
      setIsGeneratingDescription(false);
    }
  };

  useEffect(
    () => registerSaveHandler(handleSave),
    [handleSave, registerSaveHandler]
  );

  const handleOpenPlayground = () => {
    if (!currentProject) return;
    try {
      saveDraft(formData);
      router.push(openDraftPlayground({ kind: "agent", config: formData, projectId: currentProject.id, editorId: id }));
    } catch {
      addToast("Could not preserve the Agent draft. Try opening Playground again.", "error");
    }
  };

  const changeView = (next: AgentView) => {
    if (next === view) return;
    if (next === "configuration") setIsAdvancedOpen(false);
    setFocusReleaseComposer(false);
    setView(next);
  };

  const selectVersion = (nextReleaseId: string | null) => {
    setReleaseId(nextReleaseId);
    setFocusReleaseComposer(false);
  };

  const releaseTestHref = (release: AgentRelease) =>
    releasePlaygroundHref(buildProjectHref(projectId, "playground"), "agent", id, release.id);

  const handleCreateRelease = async (changelog: string, releaseNotes: string) => {
    // Releases freeze the saved working revision only; never the editor draft.
    if (isDirty || isSaving || !formData.draft_revision || !releases.collectionUrl) {
      return "Save your working changes before creating a release.";
    }
    try {
      const response = await fetch(releases.collectionUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedRevision: formData.draft_revision, changelog, releaseNotes }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.release) {
        throw new Error(releaseMessage(data?.error, "Could not create the release."));
      }
      const created = data.release as AgentRelease;
      releases.rememberRelease(created);
      setReleaseId(created.id);
      addToast(`Released v${created.version} from saved revision ${created.source_revision}.`, "success");
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : "Could not create the release.";
    }
  };

  const handleShellKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== "s") return;
    if ((event.target as HTMLElement).closest('[role="dialog"]')) return;
    event.preventDefault();
    if (!isReadOnlyView) void handleSave();
  };

  if (isLoading) {
    return (
      <div
        role="status"
        style={theme.style}
        className="flex h-full flex-col items-center justify-center rounded-none bg-white/80 backdrop-blur-sm"
      >
        <Loader2 className="w-8 h-8 text-[var(--entity-500)] animate-spin mb-4" />
        <p className="type-ui text-slate-500 font-medium">
          Loading agent settings...
        </p>
      </div>
    );
  }

  if (loadError) {
    return <p role="alert" className="p-6 text-red-700">{loadError}</p>;
  }

  const isNameMissing = !formData.name.trim();
  const working = { revision: formData.draft_revision, isDirty, isSaving, isNew: false };
  const customModel = formData.model ? resolveAgentModel(formData) : null;
  const advancedSummary = customModel
    ? `${getSupportedModel(customModel.model_name).label} · Reasoning: ${REASONING_EFFORT_OPTIONS
      .find((option) => option.id === customModel.reasoning_effort)?.label.replace(/ \(default\)$/, "") ?? customModel.reasoning_effort}`
    : "Shared Agent default model";

  let headerStatus: React.ReactNode = null;
  let headerActions: React.ReactNode;
  if (view === "releases") {
    // The releases view shows the composer whenever no release is selected.
    headerActions = releaseId ? (
      <button
        type="button"
        className={WORKSTATION_PRIMARY_BUTTON_CLASS}
        onClick={() => { setReleaseId(null); setFocusReleaseComposer(true); }}
      >
        <Plus aria-hidden="true" />
        Create release
      </button>
    ) : null;
  } else if (isReadOnlyView) {
    headerStatus = <AgentSaveState tone="locked" label="Read-only release" />;
    headerActions = contextRelease ? (
      <Link
        data-testid="agent-editor-test-release"
        className={WORKSTATION_BUTTON_CLASS}
        href={releaseTestHref(contextRelease)}
        title={`Open Playground pinned to release ${contextRelease.id}`}
      >
        <Play aria-hidden="true" />
        Test v{contextRelease.version}
      </Link>
    ) : (
      <button type="button" className={WORKSTATION_BUTTON_CLASS} disabled>
        <Play aria-hidden="true" />
        Test {contextVersion ? `v${contextVersion}` : "release"}
      </button>
    );
  } else {
    headerStatus = isSaving
      ? <AgentSaveState tone="saving" label="Saving…" />
      : isDirty
        ? <AgentSaveState tone="dirty" label="Unsaved changes" />
        : <AgentSaveState tone="saved" label={formData.draft_revision ? `Saved · rev ${formData.draft_revision}` : "Saved"} />;
    headerActions = (
      <>
        <button
          data-testid="agent-editor-test"
          type="button"
          disabled={isSaving || isGeneratingDescription}
          onClick={handleOpenPlayground}
          title="Test the working copy in Playground"
          className={WORKSTATION_BUTTON_CLASS}
        >
          <Play aria-hidden="true" />
          <span className="max-sm:sr-only">Test</span>
        </button>
        <button
          data-testid="agent-editor-save"
          type="button"
          onClick={() => void handleSave()}
          aria-keyshortcuts="Control+S Meta+S"
          title="Save working copy (⌘/Ctrl S)"
          disabled={isSaving || isGeneratingDescription || isNameMissing}
          className={WORKSTATION_PRIMARY_BUTTON_CLASS}
        >
          {isSaving ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Save aria-hidden="true" />}
          Save
        </button>
      </>
    );
  }

  return (
    <div
      style={theme.style}
      className="relative flex h-full min-h-0 w-full overflow-hidden bg-transparent"
    >
      <div
        data-testid="agent-editor-shell"
        onKeyDown={handleShellKeyDown}
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-none border border-slate-200 bg-white"
      >
        <WorkstationHeader
          name={formData.name}
          untitledLabel="Untitled Agent"
          description={formData.description}
          icon={<Bot />}
          leading={onBack && (
            <button type="button" aria-label="Back to Agents" title="Back to Agents" onClick={onBack}
              className={`${WORKSTATION_GHOST_BUTTON_CLASS} -ml-1.5 w-[30px] px-0`}>
              <ArrowLeft aria-hidden="true" />
            </button>
          )}
          views={AGENT_VIEWS}
          viewsLabel="Agent views"
          testIdPrefix="agent-editor"
          view={view}
          onViewChange={changeView}
          tabId={tabId}
          panelId={panelId}
          releaseCount={releases.list.status === "ready" ? releases.list.releases.length : null}
          context={releaseId ? { kind: "release", id: releaseId, version: contextVersion } : { kind: "working" }}
          list={releases.list}
          workingDetail={`Editable · ${workingRevisionText(working)}`}
          onSelectVersion={selectVersion}
          onRetryReleases={releases.reloadList}
          status={headerStatus}
          actions={headerActions}
        />

        {saveError && !isReadOnlyView ? (
          <p role="alert" className="shrink-0 border-b border-red-100 bg-red-50 px-3.5 py-1.5 text-pane-body font-semibold text-red-600">
            {saveError}
          </p>
        ) : null}

        <div
          role="tabpanel"
          id={panelId("configuration")}
          aria-labelledby={tabId("configuration")}
          data-testid="agent-editor-configuration-panel"
          hidden={view !== "configuration"}
          className={view === "configuration" ? "flex min-h-0 flex-1 flex-col overflow-hidden bg-white" : "hidden"}
        >
          {isReadOnlyView && (
            <>
              <ReadOnlyReleaseBanner what="configuration" testId="agent-editor-release-banner" version={contextVersion}
                release={contextRelease ?? undefined} onBack={() => selectVersion(null)} />
              <div className="min-h-0 flex-1">
                {contextRelease
                  ? <FrozenAgentConfiguration key={contextRelease.id} release={contextRelease} />
                  : <ReleaseContextPending detail={releases.detail} version={contextVersion} onRetry={releases.retryDetail} onBack={() => selectVersion(null)} />}
              </div>
            </>
          )}
          {!isReadOnlyView && (
            <div className="app-scrollbar min-h-0 flex-1 overflow-y-auto">
              <fieldset disabled={isSaving} aria-label="Agent configuration, working copy" className={`${CONFIG_PAGE_CLASS} min-w-0`}>
                <ConfigSection title="General" help="Names this Agent and describes what it does.">
                  <div>
                    <label htmlFor="agent_title" className={CONFIG_LABEL_CLASS}>Agent Name</label>
                    <input
                      id="agent_title"
                      name="name"
                      type="text"
                      required
                      value={formData.name}
                      onChange={handleChange}
                      placeholder="Untitled Agent"
                      aria-invalid={isNameMissing || undefined}
                      aria-describedby={isNameMissing ? nameErrorId : undefined}
                      className={configControlClass()}
                    />
                    {isNameMissing && (
                      <p id={nameErrorId} className="mt-1.5 text-pane-meta text-red-700">Add a name to save this Agent.</p>
                    )}
                  </div>
                  <div>
                    <label htmlFor="agent_description" className={CONFIG_LABEL_CLASS}>Agent Description</label>
                    <div className="relative">
                      <textarea
                        id="agent_description"
                        name="description"
                        ref={descriptionTextareaRef}
                        rows={2}
                        value={formData.description}
                        onChange={handleChange}
                        placeholder="Describe what this Agent does."
                        className={`${configControlClass({ multiline: true, inlineAction: true })} resize-none overflow-hidden`}
                      />
                      <button
                        type="button"
                        onClick={handleGenerateDescription}
                        disabled={isGeneratingDescription || (!formData.name.trim() && !formData.system_prompt?.trim())}
                        aria-label={isGeneratingDescription ? "Generating agent description" : "Generate agent description with AI"}
                        aria-busy={isGeneratingDescription}
                        title="Generate a description from the name and behavior"
                        className={`${WORKSTATION_GHOST_SMALL_BUTTON_CLASS} absolute bottom-[7px] right-[7px]`}
                      >
                        {isGeneratingDescription
                          ? <Loader2 aria-hidden="true" className="animate-spin" />
                          : <Sparkles aria-hidden="true" className="text-[var(--entity-600)]" />}
                        {isGeneratingDescription ? "Generating…" : "Generate"}
                      </button>
                    </div>
                  </div>
                  <TagEditor tags={formData.tags} onChange={tags => updateForm({ ...formData, tags })} />
                </ConfigSection>

                <AgentSkillPicker
                  projectId={projectId}
                  selectedSkillIds={formData.skills}
                  onChange={handleSkillsChange}
                  selectedReleases={formData.skill_releases ?? []}
                  onReleasesChange={skill_releases => updateForm({ ...formData, skill_releases })}
                />

                <ConfigSection title="Behavior" help="How this Agent reasons about a request and uses its attached Skills.">
                  <div>
                    <label htmlFor="system_prompt" className={CONFIG_LABEL_CLASS}>Behavior Prompt</label>
                    <textarea
                      data-testid="agent-editor-system-prompt"
                      id="system_prompt"
                      name="system_prompt"
                      ref={systemPromptTextareaRef}
                      rows={3}
                      value={formData.system_prompt}
                      onChange={handleChange}
                      placeholder="e.g., execute the task carefully, rely on assigned skills, and return structured outputs."
                      className={`${configControlClass({ multiline: true, mono: true })} resize-none overflow-hidden`}
                    />
                  </div>
                </ConfigSection>

                <div className="border-t border-slate-100 pt-5">
                  <button
                    type="button"
                    aria-label="Advanced configuration"
                    aria-expanded={isAdvancedOpen}
                    aria-controls={advancedId}
                    aria-describedby={isAdvancedOpen ? undefined : advancedSummaryId}
                    onClick={() => setIsAdvancedOpen(value => !value)}
                    className="flex h-10 w-full min-w-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)]"
                  >
                    <ChevronRight aria-hidden="true" className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${isAdvancedOpen ? "rotate-90" : ""}`} />
                    <span className="shrink-0 text-pane-section font-[650] text-slate-900">Advanced configuration</span>
                    {!isAdvancedOpen && (
                      <span id={advancedSummaryId} className="ml-auto min-w-0 truncate pl-3 text-pane-meta text-slate-500 max-sm:sr-only">
                        {advancedSummary}
                      </span>
                    )}
                  </button>
                  <div id={advancedId} hidden={!isAdvancedOpen} className="pt-3">
                    <ConfigSection title="Model" help="Fast mode uses the selected model with no reasoning. Reasoning mode uses the saved reasoning level.">
                      <label className="flex items-center gap-2 text-pane-body font-medium text-slate-700">
                        <input type="checkbox" className="h-4 w-4 accent-[var(--entity-600)]" checked={Boolean(formData.model)}
                          onChange={event => updateForm({ ...formData, model: event.target.checked ? resolveAgentModel(formData) : null })} />
                        Use a custom Agent model
                      </label>
                      {formData.model
                        ? <ModelConfigSelector value={formData.model} variant="settings" className="grid items-start gap-4 md:grid-cols-2"
                          modelLabel="Agent model" reasoningLabel="Agent reasoning level"
                          onChange={model => updateForm({ ...formData, model })} />
                        : <p className={CONFIG_HELP_CLASS}>Use the shared Agent default. Reasoning mode uses high effort; fast mode uses none.</p>}
                    </ConfigSection>
                  </div>
                </div>
              </fieldset>
            </div>
          )}
        </div>

        <div
          role="tabpanel"
          id={panelId("releases")}
          aria-labelledby={tabId("releases")}
          hidden={view !== "releases"}
          className={view === "releases" ? "min-h-0 flex-1 overflow-hidden bg-white" : "hidden"}
        >
          {view === "releases" && (
            <AgentReleasesView
              list={releases.list}
              selectedReleaseId={releaseId}
              detail={releases.detail}
              focusComposer={focusReleaseComposer}
              working={working}
              testHref={releaseTestHref}
              onSelect={selectVersion}
              onRetryList={releases.reloadList}
              onRetryDetail={releases.retryDetail}
              onOpenConfiguration={() => changeView("configuration")}
              onSaveWorking={() => void handleSave()}
              onCreate={handleCreateRelease}
              generate={draftReleaseNotes}
            />
          )}
        </div>
      </div>
    </div>
  );
}

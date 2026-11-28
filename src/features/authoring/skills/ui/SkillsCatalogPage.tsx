"use client";

import { filterResources, getResourceTags } from "@/src/features/resources/catalog";
import {
  CATALOG_PRIMARY_BUTTON_CLASS, CATALOG_ROW_ACTION_CLASS, CatalogDetail, CatalogEmpty, CatalogEmptyDescription, CatalogFilters, CatalogLoading,
  CatalogNoMatches, CatalogUpdatedAt, pluralize, ProjectCatalogLoading, ReleaseStatusBadge, ResourceCatalogFrame, ResourceCatalogList,
  ResourceCatalogRow, useCatalogFilters,
} from "@/src/features/resources/ui";
import { Suspense, useEffect, useState } from "react";
import { buildSkillEditorHref } from "@/src/features/authoring/skills";
import { Bot, Brain, Loader2, Network, Plus, Trash2 } from "lucide-react";
import {
  EntityIdentityDialog,
  ProjectRequiredPanel,
  useProject,
} from "@/src/features/platform";
import {
  createDefaultSkillOrchestration,
  DEFAULT_SKILL_CONFIG,
  type ModelConfig,
  normalizeSkillName,
} from "@/src/features/authoring";
import { SkillDeleteDialog } from "@/src/features/authoring/workspace";

interface SkillListItem {
  id: string;
  name: string;
  description: string;
  tags?: string[];
  model: ModelConfig;
  updated_at: string;
  draft_revision?: number;
  in_use?: boolean;
  used_by?: { id: string; name: string }[];
  /** Newest release; absent on a Skill created in this session. */
  latest_release?: { version: number; source_revision: number } | null;
}

function SkillsDashboardContent() {
  const filters = useCatalogFilters();
  const { currentProject, isLoading: isProjectLoading } = useProject();
  const projectId = currentProject?.id;
  const hasProject = !!projectId;
  const [skills, setSkills] = useState<SkillListItem[]>([]);
  const [loadedAt, setLoadedAt] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreatingSkill, setIsCreatingSkill] = useState(false);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [deletingSkill, setDeletingSkill] = useState<SkillListItem | null>(null);
  const [isDeletingSkill, setIsDeletingSkill] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  useEffect(() => {
    let isActive = true;

    if (!projectId) {
      setSkills([]);
      setIsLoading(false);
      return () => {
        isActive = false;
      };
    }

    setIsLoading(true);
    let controller = new AbortController();
    const cancelRequest = () => {
      isActive = false;
      controller.abort();
    };
    // Full-document navigation does not run React's effect cleanup.
    window.addEventListener("pagehide", cancelRequest);

    const fetchSkills = async () => {
      const signal = controller.signal;
      try {
        const skillsRes = await fetch(`/api/skills?projectId=${projectId}`, { signal });
        const skillsData = await skillsRes.json();
        if (!isActive || signal.aborted) return;
        setSkills(skillsData.skills || []);
        setLoadedAt(Date.now());
      } catch (error) {
        if (isActive && !signal.aborted) console.error("Failed to fetch skills", error);
      } finally {
        if (isActive && !signal.aborted) {
          setIsLoading(false);
        }
      }
    };

    const resumeRequest = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      isActive = true;
      controller = new AbortController();
      setIsLoading(true);
      void fetchSkills();
    };
    window.addEventListener("pageshow", resumeRequest);
    void fetchSkills();

    return () => {
      cancelRequest();
      window.removeEventListener("pagehide", cancelRequest);
      window.removeEventListener("pageshow", resumeRequest);
    };
  }, [projectId]);

  const confirmDelete = async () => {
    if (!deletingSkill || !currentProject) return;

    setIsDeletingSkill(true);
    setDeleteError(null);
    try {
      const res = await fetch(
        `/api/skills/${deletingSkill.id}?projectId=${currentProject.id}`,
        {
          method: "DELETE",
        }
      );

      const data = await res.json();

      if (!res.ok) {
        setDeleteError(data.error || "Failed to delete skill");
        return;
      }

      setSkills((currentSkills) =>
        currentSkills.filter((skill) => skill.id !== deletingSkill.id)
      );
      setDeletingSkill(null);
    } catch (error) {
      console.error("Failed to delete skill", error);
      setDeleteError("Failed to delete skill");
    } finally {
      setIsDeletingSkill(false);
    }
  };

  const handleCreateSkill = async (name: string, description: string) => {
    if (!currentProject?.id) return;

    if (
      skills.some(
        (skill) => normalizeSkillName(skill.name) === normalizeSkillName(name)
      )
    ) {
      throw new Error(`A skill named "${name.trim()}" already exists in this project.`);
    }

    setIsCreatingSkill(true);
    try {
      const response = await fetch("/api/skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...DEFAULT_SKILL_CONFIG,
          project_id: currentProject.id,
          name,
          description,
          orchestration: createDefaultSkillOrchestration(),
        }),
      });
      const payload = await response.json();

      if (!response.ok || !payload.skill?.id) {
        throw new Error(payload.error || "Failed to create skill");
      }

      setLoadedAt(Date.now());
      setSkills((currentSkills) => [
        payload.skill,
        ...currentSkills.filter((skill) => skill.id !== payload.skill.id),
      ]);
    } catch (error) {
      console.error("Failed to create skill", error);
      throw error;
    } finally {
      setIsCreatingSkill(false);
    }
  };

  const matchingSkills = filterResources(skills, filters.query, filters.tag);

  return (
    <ResourceCatalogFrame
      theme="skill"
      icon={<Network />}
      title="Skills"
      count={hasProject && !isProjectLoading && !isLoading ? skills.length : undefined}
      action={
        <button
          type="button"
          className={CATALOG_PRIMARY_BUTTON_CLASS}
          onClick={() => setIsCreateDialogOpen(true)}
          disabled={!hasProject || isCreatingSkill}
          title={hasProject ? undefined : "Select a project before creating skills."}
        >
          {isCreatingSkill ? <Loader2 aria-hidden="true" className="animate-spin" /> : <Plus aria-hidden="true" />}
          Create Skill
        </button>
      }
      toolbar={hasProject && skills.length > 0 ? (
        <CatalogFilters appearance="toolbar" resourceLabel="Skills" query={filters.query} tag={filters.tag} tags={getResourceTags(skills)}
          onQueryChange={filters.setQuery} onTagChange={filters.setTag} onClear={filters.clear} />
      ) : undefined}
    >
      {isProjectLoading ? (
        <p role="status" className="py-10 text-center text-sm font-medium text-slate-500">Loading project…</p>
      ) : !projectId ? (
        <ProjectRequiredPanel tone="violet" className="m-3.5" resourceLabel="skills" />
      ) : isLoading ? (
        <CatalogLoading label="Loading Skills…" />
      ) : skills.length === 0 ? (
        <CatalogEmpty icon={<Network />} title="No Skills yet">
          <CatalogEmptyDescription>Skills are deterministic workflows of model, tool and logic steps that Agents run and Apps expose.</CatalogEmptyDescription>
        </CatalogEmpty>
      ) : matchingSkills.length === 0 ? (
        <CatalogNoMatches resourceLabel="Skills" onClear={filters.clear} />
      ) : (
        <ResourceCatalogList label="Skills">
          {matchingSkills.map((skill) => {
            const latest = skill.latest_release ?? null;
            const usedBy = skill.used_by ?? [];
            return (
              <ResourceCatalogRow
                key={skill.id}
                id={`skill-${skill.id}`}
                testId="skills-card"
                dataAttributes={{ "data-skill-id": skill.id }}
                href={buildSkillEditorHref(projectId, skill.id)}
                icon={<Network />}
                name={skill.name}
                description={skill.description}
                tags={skill.tags}
                status={
                  <ReleaseStatusBadge
                    latestVersion={latest?.version ?? null}
                    hasUnreleasedChanges={!!latest && (skill.draft_revision ?? 0) > latest.source_revision}
                  />
                }
                details={<>
                  <CatalogDetail icon={<Brain aria-hidden="true" />} className="lg:w-[10rem]">
                    <span className="truncate">{skill.model?.model_name || "No model set"}</span>
                  </CatalogDetail>
                  <CatalogDetail icon={<Bot aria-hidden="true" />} className="lg:w-[7.5rem]"
                    title={usedBy.length ? `Used by ${usedBy.map((agent) => agent.name).join(", ")}` : undefined}>
                    {usedBy.length ? `Used by ${pluralize(usedBy.length, "Agent")}` : "Not used"}
                  </CatalogDetail>
                  <CatalogUpdatedAt value={skill.updated_at} now={loadedAt} />
                </>}
                action={
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError(null);
                      setDeletingSkill(skill);
                    }}
                    className={CATALOG_ROW_ACTION_CLASS}
                    title="Delete Skill"
                    aria-label={`Delete skill ${skill.name}`}
                  >
                    <Trash2 aria-hidden="true" />
                  </button>
                }
              />
            );
          })}
        </ResourceCatalogList>
      )}

      {deletingSkill ? (
        <SkillDeleteDialog
          skillName={deletingSkill.name}
          key={`${projectId}:${deletingSkill.id}`}
          projectId={projectId || ""}
          skillId={deletingSkill.id}
          isDeleting={isDeletingSkill}
          errorMessage={deleteError}
          onClose={() => {
            if (isDeletingSkill) return;
            setDeleteError(null);
            setDeletingSkill(null);
          }}
          onConfirm={confirmDelete}
        />
      ) : null}
      {isCreateDialogOpen ? (
        <EntityIdentityDialog
          mode="create"
          entityLabel="Skill"
          onClose={() => {
            if (isCreatingSkill) return;
            setIsCreateDialogOpen(false);
          }}
          onSubmit={async (name, description) =>
            handleCreateSkill(name, description)
          }
        />
      ) : null}
    </ResourceCatalogFrame>
  );
}

export default function SkillsDashboard() {
  return <Suspense fallback={<ProjectCatalogLoading section="skills" />}><SkillsDashboardContent /></Suspense>;
}

"use client";

import { buildProjectHref } from "@/src/features/platform";

import { useCallback, useEffect, useRef, useState, use } from "react";
import { useRouter } from "next/navigation";
import {
  createDefaultSkillOrchestration,
  createDefaultModelConfig,
  DEFAULT_SKILL_CONFIG,
  type SkillConfig,
} from "@/src/features/authoring";
import type { MCPServerConfig } from "@/src/features/capabilities";
import { ProjectRequiredPanel, useProject } from "@/src/features/platform";
import { v4 as uuidv4 } from "uuid";
import { ConfigPanel } from "./ConfigPanel";
import { useUnsavedChangesGuard } from "../../workspace/useUnsavedChangesGuard";
import { registerWorkspaceUnsavedChangesGuard } from "../../workspace/unsavedChangesRegistry";

function normalizeSkillConfig(
  skill: Partial<SkillConfig> | null | undefined,
  projectId: string
): SkillConfig {
  return {
    ...DEFAULT_SKILL_CONFIG,
    ...skill,
    project_id: skill?.project_id || projectId,
    model: createDefaultModelConfig(skill?.model),
    orchestration:
      skill?.orchestration &&
      Array.isArray(skill.orchestration.nodes) &&
      skill.orchestration.nodes.length > 0
        ? skill.orchestration
        : createDefaultSkillOrchestration(),
  };
}

function StandaloneSkillEditor({ id, projectId }: { id: string; projectId: string }) {
  const router = useRouter();
  const isNew = id === "new";
  const [editorProjectId] = useState(projectId);
  const session = useUnsavedChangesGuard<SkillConfig>({
    draftKey: `skill-draft:${editorProjectId}:${id}`,
  });
  const { markDirty, restoreDraft, setLastSavedSnapshot } = session;
  const configRef = useRef<SkillConfig | null>(null);

  useEffect(
    () => registerWorkspaceUnsavedChangesGuard(session.confirmBeforeLeave),
    [session.confirmBeforeLeave]
  );
  useEffect(() => {
    if (projectId !== editorProjectId) router.replace(buildProjectHref(projectId));
  }, [editorProjectId, projectId, router]);

  const [config, setConfig] = useState<SkillConfig | null>(null);
  const [availableServers, setAvailableServers] = useState<MCPServerConfig[]>(
    []
  );
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const handleConfigChange = useCallback<React.Dispatch<React.SetStateAction<SkillConfig>>>((update) => {
    if (!configRef.current) return;
    const next = typeof update === "function" ? update(configRef.current) : update;
    configRef.current = next;
    setConfig(next);
    markDirty(next);
  }, [markDirty]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    const fetchData = async () => {
      setIsLoading(true);
      setLoadError(null);

      try {
        const response = await fetch(`/api/mcp-servers?projectId=${editorProjectId}`, { signal: controller.signal });
        const serversRes = await response.json();
        if (!response.ok) throw new Error(serversRes.error || "Failed to load MCP servers");
        if (cancelled) return;
        setAvailableServers(serversRes.servers ?? []);

        let saved: SkillConfig;
        if (isNew) {
          saved = normalizeSkillConfig({ id: uuidv4() }, editorProjectId);
        } else {
          const res = await fetch(`/api/skills/${id}?projectId=${editorProjectId}`, { signal: controller.signal });
          const data = await res.json();
          if (cancelled) return;
          if (!res.ok || !data.skill) {
            throw new Error(data.error || "Failed to load skill");
          }
          saved = normalizeSkillConfig(data.skill, editorProjectId);
        }

        setLastSavedSnapshot(saved);
        const draft = restoreDraft();
        const restored = draft?.project_id === editorProjectId && (isNew || draft.id === id)
          ? normalizeSkillConfig(draft, editorProjectId)
          : null;
        configRef.current = restored ?? saved;
        setConfig(configRef.current);
        if (restored) markDirty(configRef.current);
      } catch {
        if (!cancelled) {
          console.error("Failed to load skill or server data");
          setLoadError("Failed to load skill or server data");
          setConfig(null);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    fetchData();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [id, isNew, editorProjectId, markDirty, restoreDraft, setLastSavedSnapshot]);

  // Do not load this Skill under a newly selected project while navigation completes.
  if (projectId !== editorProjectId) {
    return <p role="status" className="p-6">Opening Skills...</p>;
  }

  const isEditorLoading = isLoading || (!config && !loadError);

  if (loadError && !isEditorLoading && !config) {
    return (
      <div className="h-full w-full flex overflow-hidden bg-slate-50">
        <div className="app-editor-body app-scrollbar min-w-0 flex-1">
          <div className="mx-auto max-w-4xl rounded-2xl border border-rose-200 bg-rose-50 p-5 text-rose-700">
            {loadError}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full w-full flex overflow-hidden bg-slate-50">
      <div className="h-full min-w-0 flex-1 overflow-hidden">
        <ConfigPanel
          config={config || DEFAULT_SKILL_CONFIG}
          setConfig={handleConfigChange}
          session={session}
          projectId={editorProjectId}
          isNew={isNew}
          availableServers={availableServers}
          isLoading={isEditorLoading}
          onBack={() => void session.confirmBeforeLeave(() => router.push(buildProjectHref(editorProjectId, "skills")))}
        />
      </div>
      {session.modal}
    </div>
  );
}

export function SkillEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { currentProject, isLoading } = useProject();
  if (isLoading) return <p role="status" className="p-6">Loading project...</p>;
  if (!currentProject) {
    return <ProjectRequiredPanel tone="violet" variant="editor" resourceLabel="skills" />;
  }
  return <StandaloneSkillEditor key={id} id={id} projectId={currentProject.id} />;
}

export default SkillEditorPage;

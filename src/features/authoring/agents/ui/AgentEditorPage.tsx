"use client";

import { buildProjectHref } from "@/src/features/platform";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ProjectRequiredPanel, useProject } from "@/src/features/platform";
import type { AgentConfig } from "@/src/features/authoring";
import { AgentEditor } from "./AgentEditor";
import { useUnsavedChangesGuard } from "../../workspace/useUnsavedChangesGuard";
import { registerWorkspaceUnsavedChangesGuard } from "../../workspace/unsavedChangesRegistry";

function StandaloneAgentEditor({ id, projectId }: { id: string; projectId: string }) {
  const router = useRouter();
  const [editorProjectId] = useState(projectId);
  const session = useUnsavedChangesGuard<AgentConfig>({
    draftKey: `agent-draft:${editorProjectId}:${id}`,
  });

  useEffect(
    () => registerWorkspaceUnsavedChangesGuard(session.confirmBeforeLeave),
    [session.confirmBeforeLeave]
  );

  useEffect(() => {
    if (projectId !== editorProjectId) router.replace(buildProjectHref(projectId));
  }, [editorProjectId, projectId, router]);

  // A scope change must not load the previous Agent under the new project.
  if (projectId !== editorProjectId) {
    return <p role="status" className="p-6">Opening Skills...</p>;
  }

  return (
    <div className="h-full min-h-0">
      <AgentEditor
        id={id}
        session={session}
        onBack={() => void session.confirmBeforeLeave(() => router.push(buildProjectHref(projectId, "agents")))}
      />
      {session.modal}
    </div>
  );
}

export function AgentEditorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { currentProject, isLoading } = useProject();

  if (isLoading) return <p role="status" className="p-6">Loading project...</p>;
  if (!currentProject) {
    return <ProjectRequiredPanel tone="fuchsia" variant="editor" resourceLabel="agents" />;
  }

  return <StandaloneAgentEditor key={id} id={id} projectId={currentProject.id} />;
}

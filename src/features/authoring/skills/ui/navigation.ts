import { buildProjectHref } from "@/src/features/platform";

export function buildSkillEditorHref(projectId: string, skillId: string, openPlayground = false) {
  const path = buildProjectHref(projectId, "skills", skillId);
  return openPlayground
    ? `${buildProjectHref(projectId, "playground")}?${new URLSearchParams({ kind: "skill", id: skillId })}`
    : path;
}

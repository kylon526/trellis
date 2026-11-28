import type { AgentConfig, SkillConfig } from "@/src/features/authoring";
import { buildProjectHref } from "@/src/features/platform";

export type PlaygroundResource =
  | { kind: "skill"; config: SkillConfig }
  | { kind: "agent"; config: AgentConfig };
export type PlaygroundDraft = PlaygroundResource & { projectId: string; editorId: string };

// Navigation-only snapshots live in this tab's memory. The existing editor
// draft cache owns reload recovery; no server draft or version is created.
const drafts = new Map<string, PlaygroundDraft>();

export function openDraftPlayground(draft: PlaygroundDraft): string {
  const token = crypto.randomUUID();
  drafts.set(token, structuredClone(draft));
  if (drafts.size > 20) drafts.delete(drafts.keys().next().value!);
  const query = new URLSearchParams({ kind: draft.kind, id: draft.config.id, draft: token, editor: draft.editorId });
  return `${buildProjectHref(draft.projectId, "playground")}?${query}`;
}

export function getPlaygroundDraft(token: string, projectId: string): PlaygroundDraft | undefined {
  const draft = drafts.get(token);
  return draft?.projectId === projectId ? draft : undefined;
}

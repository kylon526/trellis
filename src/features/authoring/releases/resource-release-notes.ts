import type { SupabaseClient } from "@supabase/supabase-js";
import type { SkillReleaseBinding } from "@/src/features/authoring";
import {
  clip, draftReleaseText, loadResourceReleases, parseDraftRequest, releaseText, resourceReleasesBetween,
  type GeneratedReleaseText, type ReleaseText,
} from "./release-notes";
import { assertReleaseUuid, canonicalJson, jsonSnapshot, ReleaseError, workingSource } from "./snapshot";
import type { AgentReleaseSnapshot, WorkingAgent, WorkingSkill } from "./types";

/**
 * Drafts Skill and Agent release text from what changed between the saved
 * working copy and the latest release. Layout-only edits (node positions and
 * the canvas viewport) are not changes.
 */

const MAX_LISTED = 30;
type FieldChange = { field: string; before?: string; after?: string };
type Listed<T> = { items: T[]; omitted?: number };
type PreviousRelease = { version: number; changelog: string };

const same = (left: unknown, right: unknown) => canonicalJson(jsonSnapshot(left ?? null)) === canonicalJson(jsonSnapshot(right ?? null));
const describe = (value: unknown, max: number) => typeof value === "string" ? clip(value, max) : clip(JSON.stringify(value ?? null), max);
const listed = <T,>(items: T[]): Listed<T> => items.length > MAX_LISTED ? { items: items.slice(0, MAX_LISTED), omitted: items.length - MAX_LISTED } : { items };

function fieldChanges(before: Record<string, unknown>, after: Record<string, unknown>, fields: string[], max: number): FieldChange[] {
  return fields.filter(field => !same(before[field], after[field]))
    .map(field => ({ field, before: describe(before[field], max), after: describe(after[field], max) }));
}

type GraphNode = { id: string; type: string; data?: Record<string, unknown> };
type GraphLink = { source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null };
type Graph = { nodes?: GraphNode[]; edges?: GraphLink[]; editor?: { dataConnections?: GraphLink[] } };

function nodeLabel(node: GraphNode) { return clip(typeof node.data?.label === "string" ? node.data.label : "", 120) || node.type; }

/** Nodes, control edges, and data wires that differ, named by node label. */
function graphChanges(before: Graph | undefined, after: Graph | undefined) {
  const oldNodes = new Map((before?.nodes ?? []).map(node => [node.id, node]));
  const newNodes = new Map((after?.nodes ?? []).map(node => [node.id, node]));
  const name = (id: string) => { const node = newNodes.get(id) ?? oldNodes.get(id); return node ? nodeLabel(node) : id; };
  const added = [...newNodes.values()].filter(node => !oldNodes.has(node.id)).map(node => ({ type: node.type, label: nodeLabel(node) }));
  const removed = [...oldNodes.values()].filter(node => !newNodes.has(node.id)).map(node => ({ type: node.type, label: nodeLabel(node) }));
  const changed = [...newNodes.values()].flatMap(node => {
    const old = oldNodes.get(node.id);
    if (!old) return [];
    const data = { ...old.data, ...node.data };
    const fields = fieldChanges(old.data ?? {}, node.data ?? {}, Object.keys(data), 400);
    if (old.type !== node.type) fields.unshift({ field: "type", before: old.type, after: node.type });
    return fields.length ? [{ type: node.type, label: nodeLabel(node), fields }] : [];
  });
  const links = (graph: Graph | undefined, pick: (graph: Graph) => GraphLink[] | undefined) => new Map((graph ? pick(graph) ?? [] : [])
    .map(link => [`${link.source}:${link.sourceHandle ?? ""}>${link.target}:${link.targetHandle ?? ""}`, link]));
  const linkChanges = (pick: (graph: Graph) => GraphLink[] | undefined) => {
    const old = links(before, pick), next = links(after, pick);
    const show = (link: GraphLink) => `${name(link.source)}${link.sourceHandle ? `.${link.sourceHandle}` : ""} → ${name(link.target)}${link.targetHandle ? `.${link.targetHandle}` : ""}`;
    return {
      added: listed([...next].filter(([key]) => !old.has(key)).map(([, link]) => show(link))),
      removed: listed([...old].filter(([key]) => !next.has(key)).map(([, link]) => show(link))),
    };
  };
  const edges = linkChanges(graph => graph.edges);
  const wires = linkChanges(graph => graph.editor?.dataConnections);
  const empty = (change: { added: Listed<string>; removed: Listed<string> }) => !change.added.items.length && !change.removed.items.length;
  if (!added.length && !removed.length && !changed.length && empty(edges) && empty(wires)) return null;
  return { addedNodes: listed(added), removedNodes: listed(removed), changedNodes: listed(changed), controlFlow: edges, dataWires: wires };
}

async function latestRelease<T>(client: SupabaseClient, table: "skill_releases" | "agent_releases", column: "skill_id" | "agent_id", projectId: string, resourceId: string, select: string) {
  const { data, error } = await client.from(table).select(select).eq("project_id", projectId).eq(column, resourceId)
    .order("version", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load the latest release.");
  return data as T | null;
}

async function loadWorking<T extends { draft_revision: number }>(client: SupabaseClient, table: "skills" | "agents", label: string, projectId: string, resourceId: string, value: unknown) {
  assertReleaseUuid(projectId); assertReleaseUuid(resourceId);
  const expectedRevision = parseDraftRequest(value);
  const { data, error } = await client.from(table).select("*").eq("project_id", projectId).eq("id", resourceId).maybeSingle();
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, `Could not load the saved ${label}.`);
  if (!data) throw new ReleaseError("RESOURCE_NOT_FOUND", 404, `${label} not found.`);
  const working = data as T;
  if (working.draft_revision !== expectedRevision) throw new ReleaseError("SOURCE_REVISION_CHANGED", 409, `The ${label} changed. Reload it before drafting release notes.`);
  return working;
}

const unchanged = (previous: PreviousRelease): GeneratedReleaseText => ({ changelog: `Republish v${previous.version} without functional changes`, releaseNotes: "" });

const SKILL_FIELDS = ["name", "description", "tags", "system_prompt", "model", "state_schema", "persistence", "mcp_servers"];

export async function draftSkillReleaseNotes(client: SupabaseClient, projectId: string, skillId: string, value: unknown): Promise<GeneratedReleaseText> {
  const skill = workingSource(await loadWorking<WorkingSkill>(client, "skills", "Skill", projectId, skillId, value));
  const previous = await latestRelease<PreviousRelease & { source_json: WorkingSkill }>(client, "skill_releases", "skill_id", projectId, skillId, "version,changelog,source_json");
  const context = previous ? {
    previousRelease: { version: previous.version, changelog: clip(previous.changelog, 500) },
    nextVersion: previous.version + 1,
    settings: fieldChanges(previous.source_json as unknown as Record<string, unknown>, skill as unknown as Record<string, unknown>, SKILL_FIELDS, 1500),
    graph: graphChanges(previous.source_json.orchestration as Graph | undefined, skill.orchestration as Graph | undefined),
  } : null;
  if (previous && context && !context.settings.length && !context.graph) return unchanged(previous);
  return draftReleaseText(`You draft release notes for a new version of a Skill. A Skill is a workflow graph: a trigger receives input, nodes call models, tools, and connection actions, and a response node returns the result. Agents and Apps pin exact Skill versions.

You receive the Skill and its previous release (if any). "settings" lists changed Skill settings with clipped before/after values. "graph" lists added, removed, and changed nodes by label, plus changed control flow and data wires. For a first release you receive the Skill's settings and nodes instead.

Call out changes to the trigger's expected input or the response output as breaking for callers.`, context ? {
    skill: { name: clip(skill.name, 200), description: clip(skill.description, 1000) }, ...context,
  } : {
    skill: { name: clip(skill.name, 200), description: clip(skill.description, 1000), instructions: clip(skill.system_prompt, 2000) },
    nextVersion: 1, firstRelease: true,
    nodes: listed((skill.orchestration?.nodes ?? []).map(node => ({ type: node.type, label: nodeLabel(node as GraphNode) }))),
  });
}

const AGENT_FIELDS = ["name", "description", "tags", "system_prompt", "model"];
type SkillChange = { skill: string; change: "added" | "removed" | "updated" | "downgraded"; fromVersion?: number; toVersion?: number; skillReleases?: ReleaseText[] };

/** Pinned Skill releases that differ from the previous release, with the Skill release notes that explain them. */
async function skillChanges(client: SupabaseClient, projectId: string, before: SkillReleaseBinding[], after: SkillReleaseBinding[]) {
  const releases = await loadResourceReleases(client, projectId, "skill", [...new Set([...before, ...after].map(binding => binding.skill_release_id))]);
  const changes: SkillChange[] = [];
  for (const binding of after) {
    const next = releases.get(binding.skill_release_id);
    if (!next) continue;
    const old = before.find(candidate => candidate.skill_id === binding.skill_id);
    const prior = old && releases.get(old.skill_release_id);
    const name = clip(next.name, 200) || "Untitled Skill";
    if (!prior) changes.push({ skill: name, change: "added", toVersion: next.version, skillReleases: [releaseText(next)] });
    else if (next.version > prior.version) changes.push({ skill: name, change: "updated", fromVersion: prior.version, toVersion: next.version,
      skillReleases: await resourceReleasesBetween(client, projectId, "skill", binding.skill_id, prior.version, next.version) });
    else if (next.version < prior.version) changes.push({ skill: name, change: "downgraded", fromVersion: prior.version, toVersion: next.version });
  }
  for (const old of before) {
    if (after.some(binding => binding.skill_id === old.skill_id)) continue;
    const prior = releases.get(old.skill_release_id);
    changes.push({ skill: clip(prior?.name, 200) || "Untitled Skill", change: "removed", fromVersion: prior?.version });
  }
  return changes;
}

export async function draftAgentReleaseNotes(client: SupabaseClient, projectId: string, agentId: string, value: unknown): Promise<GeneratedReleaseText> {
  const agent = workingSource(await loadWorking<WorkingAgent>(client, "agents", "Agent", projectId, agentId, value));
  const previous = await latestRelease<PreviousRelease & { snapshot_json: AgentReleaseSnapshot }>(client, "agent_releases", "agent_id", projectId, agentId, "version,changelog,snapshot_json");
  const bindings = (agent.skill_releases ?? []).filter(binding => (agent.skills ?? []).includes(binding.skill_id));
  const skills = await skillChanges(client, projectId, previous?.snapshot_json.skill_bindings ?? [], bindings);
  const settings = previous ? fieldChanges(previous.snapshot_json.source as unknown as Record<string, unknown>, agent as unknown as Record<string, unknown>, AGENT_FIELDS, 1500) : [];
  if (previous && !settings.length && !skills.length) return unchanged(previous);
  return draftReleaseText(`You draft release notes for a new version of an Agent. An Agent follows its behavior prompt and calls pinned, exact Skill versions as tools. Apps pin exact Agent versions.

You receive the Agent, its previous release (if any), changed settings with clipped before/after values, and each pinned Skill that changed. "skillReleases" holds the changelog summary and release notes of each Skill release adopted by this Agent release; use them as the primary source for what changed in those Skills. For a first release you receive the Agent's behavior and its pinned Skills instead.

Call out removed Skills and Skill downgrades as possible regressions.`, {
    agent: { name: clip(agent.name, 200), description: clip(agent.description, 1000), ...(previous ? {} : { behavior: clip(agent.system_prompt, 2000) }) },
    previousRelease: previous ? { version: previous.version, changelog: clip(previous.changelog, 500) } : null,
    nextVersion: (previous?.version ?? 0) + 1,
    ...(previous ? { settings } : { firstRelease: true }),
    skills,
  });
}

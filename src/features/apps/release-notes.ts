import type { SupabaseClient } from "@supabase/supabase-js";
import {
  clip, draftReleaseText, loadResourceReleases, parseDraftRequest, ReleaseError, releaseText, resourceReleasesBetween,
  type GeneratedReleaseText, type ReleaseText, type ResourceRelease,
} from "@/src/features/authoring/releases";
import { getApp } from "./service";
import type { AppEntryPoint, AppRelease } from "./types";

type Kind = AppEntryPoint["kind"];
type EntryPointChange = {
  entryPoint: string; kind: Kind; name: string;
  change: "added" | "removed" | "updated" | "downgraded" | "replaced" | "unchanged";
  fromVersion?: number; toVersion?: number; replaces?: string;
  resourceReleases?: ReleaseText[];
};
export type { GeneratedReleaseText };

/** Describes how the saved composition differs from the latest App release, with the component release notes that explain it. */
async function releaseNotesContext(client: SupabaseClient, projectId: string, appId: string, expectedRevision: number) {
  const app = await getApp(client, projectId, appId);
  if (app.composition_revision !== expectedRevision) throw new ReleaseError("SOURCE_REVISION_CHANGED", 409, "The App changed. Reload it before drafting release notes.");
  const { data: latest, error } = await client.from("app_releases").select("*").eq("project_id", projectId).eq("app_id", appId)
    .order("version", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new ReleaseError("INTERNAL_ERROR", 500, "Could not load App releases.");
  const previous = latest as AppRelease | null;
  const current = app.composition_json.entry_points;
  const before = previous?.manifest_json.entry_points ?? [];
  const lookup = new Map<string, ResourceRelease>();
  for (const kind of ["skill", "agent"] as const) {
    const ids = [...new Set([...current, ...before].filter(point => point.kind === kind).map(point => point.release_id))];
    for (const [id, release] of await loadResourceReleases(client, projectId, kind, ids)) lookup.set(`${kind}:${id}`, release);
  }
  const find = (point: AppEntryPoint) => lookup.get(`${point.kind}:${point.release_id}`);

  const changes: EntryPointChange[] = [];
  for (const point of current) {
    const next = find(point);
    if (!next) continue;
    const old = before.find(candidate => candidate.id === point.id);
    const prior = old && find(old);
    const base = { entryPoint: point.id, kind: point.kind, name: next.name, toVersion: next.version };
    if (!old || !prior) {
      changes.push({ ...base, change: "added", resourceReleases: [releaseText(next)] });
    } else if (old.kind !== point.kind || prior.resourceId !== next.resourceId) {
      changes.push({ ...base, change: "replaced", replaces: `${old.kind === "agent" ? "Agent" : "Skill"} ${prior.name} v${prior.version}`, resourceReleases: [releaseText(next)] });
    } else if (next.version > prior.version) {
      changes.push({ ...base, change: "updated", fromVersion: prior.version,
        resourceReleases: await resourceReleasesBetween(client, projectId, point.kind, next.resourceId, prior.version, next.version) });
    } else if (next.version < prior.version) {
      changes.push({ ...base, change: "downgraded", fromVersion: prior.version });
    } else {
      changes.push({ ...base, change: "unchanged" });
    }
  }
  for (const old of before) {
    if (current.some(point => point.id === old.id)) continue;
    const prior = find(old);
    changes.push({ entryPoint: old.id, kind: old.kind, name: prior?.name ?? "", change: "removed", fromVersion: prior?.version });
  }
  return { app, previous, changes };
}

export async function draftAppReleaseNotes(client: SupabaseClient, projectId: string, appId: string, value: unknown): Promise<GeneratedReleaseText> {
  const { app, previous, changes } = await releaseNotesContext(client, projectId, appId, parseDraftRequest(value));
  if (!changes.length) throw new ReleaseError("APP_EMPTY", 400, "Add and save at least one entry point before drafting release notes.");
  if (previous && changes.every(change => change.change === "unchanged")) {
    return { changelog: `Republish v${previous.version} composition without changes`, releaseNotes: "" };
  }
  return draftReleaseText(`You draft release notes for a new version of an App. An App exposes entry points; each entry point is pinned to one exact released Skill or Agent version, and callers invoke it by its entry point identifier.

You receive the App, its previous release (if any), and every entry point with its change since that release. "resourceReleases" holds the changelog summary and release notes of each Skill or Agent release adopted by this App release; use them as the primary source for what changed.

Name the entry point identifier in each bullet. Call out removed or replaced entry points and downgrades as breaking for callers. Omit unchanged entry points unless it is the first release.`, {
    app: { name: clip(app.name, 200), description: clip(app.description, 1000) },
    previousRelease: previous ? { version: previous.version, changelog: clip(previous.changelog, 500) } : null,
    nextVersion: (previous?.version ?? 0) + 1,
    entryPoints: changes,
  });
}

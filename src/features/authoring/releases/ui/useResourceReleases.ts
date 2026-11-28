"use client";

import { useCallback, useEffect, useState } from "react";
import type { AppRelease } from "@/src/features/apps/types";
import type { AgentRelease, ReleaseMetadata, SkillRelease } from "../types";
import { releaseMessage } from "./releaseViewHelpers";

export type ReleaseListState = {
  status: "idle" | "loading" | "ready" | "error";
  releases: ReleaseMetadata[];
  message: string;
};

export type ReleaseDetailState<Release extends ReleaseMetadata> =
  | { status: "loading" }
  | { status: "ready"; release: Release }
  | { status: "error"; message: string };

type ReleaseByKind = { skill: SkillRelease; agent: AgentRelease; app: AppRelease & ReleaseMetadata };
const RELEASE_KINDS = {
  skill: { collection: "skills", owner: "skill_id", label: "Skill" },
  agent: { collection: "agents", owner: "agent_id", label: "Agent" },
  app: { collection: "apps", owner: "app_id", label: "App" },
} as const;

/** App releases name the shared revision and schema fields after their composition and manifest. */
function toRelease<Release extends ReleaseMetadata>(row: Release | AppRelease): Release {
  return ("source_composition_revision" in row
    ? { ...row, source_revision: row.source_composition_revision, snapshot_schema_version: row.manifest_schema_version }
    : row) as Release;
}

type KeyedList = ReleaseListState & { key: string };
type KeyedDetails<Release extends ReleaseMetadata> = {
  key: string; entries: Record<string, Exclude<ReleaseDetailState<Release>, { status: "loading" }>>;
};

/**
 * Loads one Skill's, Agent's, or App's release list and the exact frozen release selected
 * as the editor's version context. Responses are keyed by the release collection
 * URL, so a late response for another resource or Project is never shown.
 */
export function useResourceReleases<Kind extends keyof ReleaseByKind>({ kind, projectId, resourceId, enabled, selectedReleaseId }: {
  kind: Kind; projectId: string; resourceId: string; enabled: boolean; selectedReleaseId: string | null;
}) {
  type Release = ReleaseByKind[Kind];
  const { collection, owner, label } = RELEASE_KINDS[kind];
  const key = enabled && projectId && resourceId ? `/api/projects/${projectId}/${collection}/${resourceId}/releases` : "";
  const [listReload, setListReload] = useState(0);
  const [list, setList] = useState<KeyedList>({ key: "", status: "idle", releases: [], message: "" });
  const [details, setDetails] = useState<KeyedDetails<Release>>({ key: "", entries: {} });

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    async function load() {
      setList(previous => ({ key, status: "loading", releases: previous.key === key ? previous.releases : [], message: "" }));
      try {
        const response = await fetch(key, { signal: controller.signal, cache: "no-store" });
        const data = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(data?.releases)) throw new Error(releaseMessage(data?.error, "Could not load releases."));
        if (!controller.signal.aborted) setList({ key, status: "ready", releases: data.releases.map(toRelease), message: "" });
      } catch (failure) {
        if (controller.signal.aborted) return;
        const message = failure instanceof Error ? failure.message : "Could not load releases.";
        setList(previous => ({ key, status: "error", releases: previous.key === key ? previous.releases : [], message }));
      }
    }
    void load();
    return () => controller.abort();
  }, [key, listReload]);

  const entry = key && selectedReleaseId && details.key === key ? details.entries[selectedReleaseId] : undefined;
  const hasEntry = Boolean(entry);
  useEffect(() => {
    if (!key || !selectedReleaseId || hasEntry) return;
    const releaseId = selectedReleaseId;
    const controller = new AbortController();
    const store = (value: KeyedDetails<Release>["entries"][string]) => setDetails(previous => ({
      key, entries: { ...(previous.key === key ? previous.entries : {}), [releaseId]: value },
    }));
    async function load() {
      try {
        const response = await fetch(`${key}/${encodeURIComponent(releaseId)}`, { signal: controller.signal, cache: "no-store" });
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(releaseMessage(data?.error, "Could not load this release."));
        const release = data?.release ? toRelease<Release>(data.release) : undefined;
        if (!release || release.id !== releaseId || (release as Record<string, unknown>)[owner] !== resourceId || release.project_id !== projectId) {
          throw new Error(`This release does not belong to the current ${label}.`);
        }
        if (!controller.signal.aborted) store({ status: "ready", release });
      } catch (failure) {
        if (!controller.signal.aborted) store({ status: "error", message: failure instanceof Error ? failure.message : "Could not load this release." });
      }
    }
    void load();
    return () => controller.abort();
  }, [hasEntry, key, label, owner, projectId, resourceId, selectedReleaseId]);

  const retryDetail = useCallback(() => {
    if (!selectedReleaseId) return;
    setDetails(previous => {
      if (previous.key !== key) return previous;
      const entries = { ...previous.entries };
      delete entries[selectedReleaseId];
      return { key, entries };
    });
  }, [key, selectedReleaseId]);

  const rememberRelease = useCallback((row: Release | AppRelease) => {
    const release = toRelease<Release>(row);
    setDetails(previous => ({ key, entries: { ...(previous.key === key ? previous.entries : {}), [release.id]: { status: "ready", release } } }));
    setListReload(value => value + 1);
  }, [key]);

  const reloadList = useCallback(() => setListReload(value => value + 1), []);

  const listState: ReleaseListState = !key
    ? { status: "idle", releases: [], message: "" }
    : list.key === key ? list : { status: "loading", releases: [], message: "" };
  const detail: ReleaseDetailState<Release> | null = !key || !selectedReleaseId ? null : entry ?? { status: "loading" };

  return { collectionUrl: key, list: listState, detail, reloadList, retryDetail, rememberRelease };
}

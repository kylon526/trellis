"use client";

import { useCallback } from "react";
import { latestRelease, type GeneratedReleaseText } from "./ReleaseWorkbench";
import { readCachedReleaseDraft, writeCachedReleaseDraft, type ReleaseDraftBasis } from "./releaseDraftCache";
import { releaseMessage } from "./releaseViewHelpers";
import type { ReleaseListState } from "./useResourceReleases";

export type DraftReleaseText = (signal: AbortSignal, options: { regenerate: boolean }) => Promise<GeneratedReleaseText>;

/**
 * The composer's `generate` for one resource: drafts from `url` for the saved
 * `revision` and reuses the draft in this browser until the revision or the
 * latest release changes, or the author regenerates. Undefined until the
 * release list is known, since a draft describes changes since its latest release.
 */
export function useReleaseDraft({ kind, resourceId, url, revision, list }: {
  kind: ReleaseDraftBasis["kind"]; resourceId: string; url: string | null; revision: number | undefined; list: ReleaseListState;
}): DraftReleaseText | undefined {
  const latestReleaseId = list.status === "ready" ? latestRelease(list.releases)?.id ?? null : undefined;
  const draft = useCallback<DraftReleaseText>(async (signal, { regenerate }) => {
    const basis = { kind, resourceId, revision: revision ?? 0, latestReleaseId: latestReleaseId ?? null };
    const cached = regenerate ? null : readCachedReleaseDraft(basis);
    if (cached) return cached;
    const response = await fetch(url!, { method: "POST", signal, cache: "no-store",
      headers: { "Content-Type": "application/json" }, body: JSON.stringify({ expectedRevision: revision }) });
    const body = await response.json().catch(() => null) as Partial<GeneratedReleaseText> & { error?: unknown } | null;
    if (!response.ok || typeof body?.changelog !== "string" || typeof body.releaseNotes !== "string") {
      throw new Error(releaseMessage(body?.error, "Could not draft release notes."));
    }
    const text = { changelog: body.changelog, releaseNotes: body.releaseNotes };
    writeCachedReleaseDraft(basis, text);
    return text;
  }, [kind, latestReleaseId, resourceId, revision, url]);
  return url && revision !== undefined && latestReleaseId !== undefined ? draft : undefined;
}

import type { GeneratedReleaseText } from "./ReleaseWorkbench";

/** What a drafted release text describes: one saved revision of a resource compared with its latest release. */
export type ReleaseDraftBasis = { kind: "app" | "skill" | "agent"; resourceId: string; revision: number; latestReleaseId: string | null };

// One entry per resource, replaced by each new draft, so storage stays bounded.
const storageKey = (basis: ReleaseDraftBasis) => `release-draft:${basis.kind}:${basis.resourceId}`;

/** The draft stored in this browser for exactly this basis, or null. Storage failures read as a miss. */
export function readCachedReleaseDraft(basis: ReleaseDraftBasis): GeneratedReleaseText | null {
  try {
    const raw = window.localStorage.getItem(storageKey(basis));
    if (!raw) return null;
    const cached: unknown = JSON.parse(raw);
    if (!cached || typeof cached !== "object") return null;
    const { revision, latestReleaseId, changelog, releaseNotes } = cached as Record<string, unknown>;
    if (revision !== basis.revision || latestReleaseId !== basis.latestReleaseId) return null;
    return typeof changelog === "string" && typeof releaseNotes === "string" ? { changelog, releaseNotes } : null;
  } catch { return null; }
}

/** Stores the draft for this basis; failing to store only means the next visit drafts again. */
export function writeCachedReleaseDraft(basis: ReleaseDraftBasis, text: GeneratedReleaseText) {
  try {
    window.localStorage.setItem(storageKey(basis), JSON.stringify({
      revision: basis.revision, latestReleaseId: basis.latestReleaseId, changelog: text.changelog, releaseNotes: text.releaseNotes,
    }));
  } catch { /* Storage unavailable or full. */ }
}

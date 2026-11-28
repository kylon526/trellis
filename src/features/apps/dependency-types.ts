export type ReleaseStatus = {
  kind: "skill" | "agent"; resourceId: string; releaseId: string; name: string;
  selectedVersion: number; latestVersion: number; latestReleaseId: string;
  hasUnpublishedDraft: boolean;
};
export type ReleaseConsumer = { kind: "agent" | "app"; resourceId: string; releaseId: string; name: string; version: number };
export type ReleaseRelationships = { selected: ReleaseStatus; dependencies: ReleaseStatus[]; consumers: ReleaseConsumer[] };

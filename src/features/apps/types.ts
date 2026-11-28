export type AppEntryPoint = {
  id: string;
  kind: "skill" | "agent";
  release_id: string;
};

export type AppComposition = { entry_points: AppEntryPoint[] };
export type AppRecord = {
  id: string; project_id: string; name: string; description: string;
  composition_revision: number; composition_json: AppComposition;
  next_release_version: number; created_at: string; updated_at: string;
};
/** An App as listed in the catalog, with its newest release (null when unreleased). */
export type AppListItem = AppRecord & {
  latest_release: { version: number; source_composition_revision: number } | null;
};
export type AppDependencies = {
  agent_release_ids: string[]; skill_release_ids: string[]; connection_ids: string[];
};
export type AppManifest = {
  schema_version: 1; project_id: string; app_id: string;
  source_composition_revision: number; entry_points: AppEntryPoint[];
  dependencies: AppDependencies;
};
export type AppKey = {
  id: string; project_id: string; app_id: string; kind: "preview" | "production";
  app_release_id: string | null; label: string; display_prefix: string;
  allowed_entry_point_ids: string[]; generation: number; revoked_at: string | null;
  /** Production keys only; null never expires. */
  expires_at: string | null;
  created_at: string;
};
export type AppRelease = {
  id: string; project_id: string; app_id: string; version: number;
  source_composition_revision: number; manifest_schema_version: number;
  manifest_json: AppManifest; content_hash: string; created_at: string;
  created_by: string; changelog: string; release_notes: string;
};
/** Published → Retiring (deadline set, issuance blocked) → Retired (final). */
export type AppReleaseLifecycle = {
  app_release_id: string; project_id: string; app_id: string;
  status: "published" | "retiring" | "retired";
  /** Deadline while retiring; kept after a deadline-driven completion. */
  retire_at: string | null; retire_time_zone: string | null;
  retirement_started_at: string | null; retired_at: string | null;
  updated_at: string; updated_by: string;
  /** Unrevoked, unexpired production keys for this release. */
  active_key_count: number;
};
/** A release as the Keys page offers it for production key issuance. */
export type KeyInventoryRelease = {
  id: string; version: number; entry_points: Array<Pick<AppEntryPoint, "id" | "kind">>;
  /** Retiring past its deadline reads as retired. */
  status: AppReleaseLifecycle["status"];
};
/** Every App in a project with its releases, and every key issued for them. */
export type KeyInventory = {
  apps: Array<{ id: string; name: string; releases: KeyInventoryRelease[] }>;
  keys: AppKey[];
};

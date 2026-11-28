import { createHash } from "node:crypto";
import { createDefaultModelConfig, type ModelConfig } from "@/src/features/authoring";
import { getExecutionModelOptions } from "@/src/features/execution";
import type { CapturedModel, ReleaseRequest } from "./types";

export class ReleaseError extends Error {
  /** `details` are public, structured facts about the failure (for example, invalid input fields). */
  constructor(readonly code: string, readonly status: number, message: string, readonly details?: Record<string, unknown>) { super(message); }
}

export function assertReleaseUuid(id: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new ReleaseError("INVALID_REQUEST", 400, "A valid resource and Project ID are required.");
  }
}

export function parseReleaseRequest(value: unknown): ReleaseRequest {
  if (!value || typeof value !== "object" || Array.isArray(value) || !("expectedRevision" in value)
    || !Number.isSafeInteger(value.expectedRevision) || Number(value.expectedRevision) < 1) {
    throw new ReleaseError("INVALID_REQUEST", 400, "Supply the saved resource's expectedRevision.");
  }
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some(key => !["expectedRevision", "changelog", "releaseNotes"].includes(key))
    || ["changelog", "releaseNotes"].some(key => input[key] !== undefined && (typeof input[key] !== "string" || (input[key] as string).length > 20_000))) {
    throw new ReleaseError("INVALID_REQUEST", 400, "Supply release notes and a changelog as text; snapshots are prepared by the server.");
  }
  return { expectedRevision: Number(input.expectedRevision), changelog: (input.changelog as string | undefined) ?? "", releaseNotes: (input.releaseNotes as string | undefined) ?? "" };
}

// Compiler objects have optional undefined properties; normalize those to JSON
// once before canonicalization. Saved JSON and generated snapshots share hashing.
export function jsonSnapshot<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${Array.from(value, canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  throw new ReleaseError("RELEASE_NOT_READY", 422, "Release payloads must contain only finite JSON values.");
}

export function snapshotHash(value: unknown) { return createHash("sha256").update(canonicalJson(value)).digest("hex"); }

export function captureModel(value: Partial<ModelConfig>): CapturedModel {
  const config = createDefaultModelConfig(value);
  return { config, adapter: { provider: config.provider, modelName: config.model_name,
    ...getExecutionModelOptions(config.model_name, config.temperature, config.reasoning_effort, config.max_tokens) } };
}

export function workingSource<T extends object>(resource: T): T {
  const result = { ...resource } as Record<string, unknown>;
  for (const field of ["compiled_manifest", "draft_revision", "next_release_version", "created_at", "updated_at"]) delete result[field];
  return jsonSnapshot(result) as T;
}

export function mapReleaseDatabaseError(error: { code: string }): never {
  if (error.code === "P2005") throw new ReleaseError("SOURCE_REVISION_CHANGED", 409, "The resource changed. Reload and review it before creating a release.");
  if (error.code === "P0002" || error.code === "42501") throw new ReleaseError("RESOURCE_NOT_FOUND", 404, "Resource not found.");
  if (error.code === "23503") throw new ReleaseError("RELEASE_NOT_READY", 422, "A pinned dependency is missing or belongs to another Project.");
  throw new ReleaseError("INTERNAL_ERROR", 500, "Could not create the release.");
}

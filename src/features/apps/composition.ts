import { assertReleaseUuid, ReleaseError } from "@/src/features/authoring/releases";
import type { AppComposition, AppEntryPoint } from "./types";

export function parseComposition(value: unknown): AppComposition {
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).some(key => key !== "entry_points") || !("entry_points" in value)
    || !Array.isArray(value.entry_points) || value.entry_points.length > 100) {
    throw new ReleaseError("INVALID_REQUEST", 400, "Supply up to 100 App entry points.");
  }
  const ids = new Set<string>();
  const entry_points = value.entry_points.map((entry: unknown): AppEntryPoint => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new ReleaseError("INVALID_REQUEST", 400, "Invalid entry point.");
    const point = entry as Record<string, unknown>;
    if (Object.keys(point).some(key => !["id", "kind", "release_id"].includes(key))
      || typeof point.id !== "string" || !/^[a-z][a-z0-9-]{0,62}$/.test(point.id)
      || ids.has(point.id) || (point.kind !== "skill" && point.kind !== "agent")
      || typeof point.release_id !== "string") {
      throw new ReleaseError("INVALID_REQUEST", 400, "Entry points need unique lowercase URL-safe aliases, a kind, and an explicit release ID.");
    }
    assertReleaseUuid(point.release_id);
    ids.add(point.id);
    return { id: point.id, kind: point.kind, release_id: point.release_id.toLowerCase() };
  });
  return { entry_points };
}

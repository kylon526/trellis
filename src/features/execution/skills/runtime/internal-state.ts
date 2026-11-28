import type { GraphState } from "./types";
import type { ManifestNode } from "@/src/features/authoring";

/**
 * Names used for compiler-generated pin channels.  Pin channels are execution
 * plumbing, not user-authored memory variables, and must not leak into reports
 * or schema-less response payloads.
 *
 */
export const isOpaquePinChannel = (key: string) =>
  key.startsWith("__pin__:");

/**
 * Gives prompts a stable, author-readable view of pin-backed state without
 * leaking compiler channel names.
 */
export function projectVisibleRunState(
  state: GraphState,
  nodes: ManifestNode[],
  internalKeys: Iterable<string> = []
): GraphState {
  const hiddenKeys = new Set(internalKeys);
  const visible = Object.fromEntries(
    Object.entries(state).filter(
      ([key]) =>
        !key.startsWith("__") &&
        !isOpaquePinChannel(key) &&
        !hiddenKeys.has(key)
    )
  );

  for (const node of nodes) {
    const mappingField =
      node.type === "trigger" ? "initialization_mapping" : "output_mapping";
    const mapping = node.data[mappingField] as
      | Record<string, unknown>
      | undefined;
    const label = String(node.data.label || node.id);

    for (const [field, channel] of Object.entries(mapping || {})) {
      if (
        typeof channel !== "string" ||
        !isOpaquePinChannel(channel) ||
        !Object.hasOwn(state, channel)
      ) {
        continue;
      }

      const preferredName = `${label}.${field}`;
      const displayName = Object.hasOwn(visible, preferredName)
        ? `${label} (${node.id}).${field}`
        : preferredName;
      visible[displayName] = state[channel];
    }
  }

  return visible;
}

/** Reports retain node results and failures, which are not prompt inputs. */
export function projectReportedRunState(
  state: GraphState,
  nodes: ManifestNode[],
  internalKeys: Iterable<string> = []
): GraphState {
  const reported = projectVisibleRunState(state, nodes, internalKeys);
  for (const key of ["__final_payload__", "__error__"] as const) {
    if (Object.hasOwn(state, key)) reported[key] = state[key];
  }
  return reported;
}

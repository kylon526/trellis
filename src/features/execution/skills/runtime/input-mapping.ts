import type {
  NodeInputBinding,
  NodeInputMappingValue,
} from "@/src/features/authoring";
import { isNodeInputConstantBinding } from "@/src/features/authoring";
import type { GraphState } from "./types";

export type ResolvedNodeInputMapping =
  | { found: true; value: unknown }
  | { found: false };

export const PRESENT_PROJECTED_INPUTS = Symbol("trellis.presentProjectedInputs");

type ProjectedGraphState = GraphState & {
  [PRESENT_PROJECTED_INPUTS]?: Set<string>;
};

const resolveBinding = (
  binding: NodeInputBinding,
  state: GraphState
): ResolvedNodeInputMapping => {
  if (isNodeInputConstantBinding(binding)) {
    return { found: true, value: binding.value };
  }

  const value = state[binding];
  if ((state as ProjectedGraphState)[PRESENT_PROJECTED_INPUTS]?.has(binding)) {
    return { found: true, value };
  }
  return value !== undefined && value !== null
    ? { found: true, value }
    : { found: false };
};

/** Resolve a compiled node input or explicit constant. */
export const resolveNodeInputMapping = (
  mapping: NodeInputMappingValue | undefined,
  state: GraphState
): ResolvedNodeInputMapping => {
  if (Array.isArray(mapping)) {
    let found = false;
    const value = mapping.reduce<unknown[]>((result, binding) => {
      const resolved = resolveBinding(binding, state);
      if (!resolved.found) return result;
      found = true;

      return result.concat(
        Array.isArray(resolved.value) ? resolved.value : [resolved.value]
      );
    }, []);

    return found ? { found: true, value } : { found: false };
  }

  if (mapping !== undefined && isNodeInputConstantBinding(mapping)) {
    return { found: true, value: mapping.value };
  }

  if (!mapping) {
    return { found: false };
  }

  return resolveBinding(mapping, state);
};

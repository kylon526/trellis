export type NodeInputConstantValue =
  | string
  | number
  | boolean
  | null
  | NodeInputConstantValue[]
  | { [key: string]: NodeInputConstantValue };

export interface NodeInputConstantBinding {
  source: "constant";
  value: NodeInputConstantValue;
}

/**
 * String bindings represent compiler-generated private pin channels. Constant bindings are explicit so their JSON value
 * keeps its scalar or structured type when the manifest is persisted.
 */
export type NodeInputBinding = string | NodeInputConstantBinding;

export type NodeInputMappingValue =
  | NodeInputBinding
  | NodeInputBinding[];

export type NodeInputMapping = Record<string, NodeInputMappingValue>;

export const REDACTED_NODE_INPUT_CONSTANT = "[redacted]";

/** Omit unselected inputs while preserving explicit constants. */
export const omitUnselectedScalarNodeInputs = (
  mapping: NodeInputMapping | undefined
): NodeInputMapping =>
  Object.fromEntries(
    Object.entries(mapping || {}).filter(([, value]) => value !== "")
  );

export const isNodeInputConstantBinding = (
  value: unknown
): value is NodeInputConstantBinding =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  "source" in value &&
  value.source === "constant" &&
  "value" in value;

const redactNodeInputBinding = (
  binding: NodeInputBinding
): NodeInputBinding =>
  isNodeInputConstantBinding(binding)
    ? { ...binding, value: REDACTED_NODE_INPUT_CONSTANT }
    : binding;

export const redactNodeInputConstants = (
  mapping: NodeInputMapping | undefined
): NodeInputMapping | undefined =>
  mapping
    ? Object.fromEntries(
        Object.entries(mapping).map(([key, value]) => [
          key,
          Array.isArray(value)
            ? value.map(redactNodeInputBinding)
            : redactNodeInputBinding(value),
        ])
      )
    : undefined;

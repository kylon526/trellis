import { isDeepStrictEqual } from "node:util";
import { getInterruptMemoryKey } from "@/src/features/authoring";
import type {
  ManifestNode,
  TriggerManifestNode,
} from "@/src/features/authoring";
import type { GraphState } from "./types";

export const IMMUTABLE_INPUT_STATE_KEY = "__immutable_input__";

export interface ImmutableInputEnvelope {
  version: 1;
  rawInput: string;
  parsedInput: GraphState;
  protectedState: GraphState;
  protectedStateKeys: string[];
}

export class ImmutableInputValidationError extends Error {
  readonly code = "IMMUTABLE_INPUT_MAPPING_CONFLICT";

  constructor(message: string) {
    super(message);
    this.name = "ImmutableInputValidationError";
  }
}

export class ImmutableInputViolationError extends Error {
  readonly code = "IMMUTABLE_INPUT_WRITE_REJECTED";

  constructor(
    readonly nodeLabel: string,
    readonly fieldPath: string,
    readonly operation: string
  ) {
    super(
      `Node "${nodeLabel}" cannot ${operation} immutable input field "${fieldPath}". Write transformed or generated data to a new field instead.`
    );
    this.name = "ImmutableInputViolationError";
  }
}

function cloneValue<T>(value: T): T {
  return structuredClone(value);
}

function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (!value || typeof value !== "object" || seen.has(value)) return value;

  seen.add(value);
  for (const child of Object.values(value as Record<string, unknown>)) {
    deepFreeze(child, seen);
  }
  return Object.freeze(value);
}

function assertAvailableStateKey(
  stateKey: string,
  sourceField: string,
  assignedSources: Map<string, string>
) {
  if (stateKey === IMMUTABLE_INPUT_STATE_KEY) {
    throw new ImmutableInputValidationError(
      `Input field "${sourceField}" cannot initialize reserved runtime field "${stateKey}".`
    );
  }

  const existingSource = assignedSources.get(stateKey);
  if (existingSource && existingSource !== sourceField) {
    throw new ImmutableInputValidationError(
      `Input fields "${existingSource}" and "${sourceField}" cannot both initialize "${stateKey}". Each original input field must retain an independent value.`
    );
  }

  assignedSources.set(stateKey, sourceField);
}

export function getProtectedInputStateKeys(
  triggerNode: TriggerManifestNode
): string[] {
  const initializationMapping = triggerNode.data.initialization_mapping || {};
  const assignedSources = new Map<string, string>();

  return Object.keys(triggerNode.data.expected_payload || {}).map(
    (sourceField) => {
      const stateKey = initializationMapping[sourceField] || sourceField;
      assertAvailableStateKey(stateKey, sourceField, assignedSources);
      return stateKey;
    }
  );
}

function getNodeOutputTargets(node: ManifestNode): string[] {
  const outputMapping = (
    node.data as { output_mapping?: Record<string, string> }
  ).output_mapping;
  const targets = outputMapping ? Object.values(outputMapping) : [];

  if (node.type === "interrupt") {
    targets.push(getInterruptMemoryKey(node.data.label, node.id));
  }

  return targets.filter(
    (target): target is string =>
      typeof target === "string" && target.trim().length > 0
  );
}

export function assertManifestPreservesImmutableInput(
  nodes: ManifestNode[],
  triggerNode: TriggerManifestNode
) {
  const protectedKeys = new Set(getProtectedInputStateKeys(triggerNode));

  for (const node of nodes) {
    const nodeLabel =
      typeof node.data.label === "string" && node.data.label.trim()
        ? node.data.label.trim()
        : node.id;

    for (const target of getNodeOutputTargets(node)) {
      if (target === IMMUTABLE_INPUT_STATE_KEY) {
        throw new ImmutableInputValidationError(
          `Node "${nodeLabel}" cannot write to reserved runtime field "${target}".`
        );
      }

      if (protectedKeys.has(target)) {
        throw new ImmutableInputValidationError(
          `Node "${nodeLabel}" cannot write to immutable input field "${target}". Map its output to a new field instead.`
        );
      }
    }
  }
}

export function createImmutableInputState(
  rawInput: string,
  parsedInput: GraphState,
  triggerNode: TriggerManifestNode
): GraphState {
  const initializationMapping = triggerNode.data.initialization_mapping || {};
  const assignedSources = new Map<string, string>();
  const initialState: GraphState = {};
  const protectedState: GraphState = {};

  for (const [sourceField, sourceValue] of Object.entries(parsedInput)) {
    const stateKey = initializationMapping[sourceField] || sourceField;
    assertAvailableStateKey(stateKey, sourceField, assignedSources);

    const stateValue = cloneValue(sourceValue);
    initialState[stateKey] = deepFreeze(stateValue);
    protectedState[stateKey] = cloneValue(sourceValue);
  }

  const envelope: ImmutableInputEnvelope = {
    version: 1,
    rawInput,
    parsedInput: cloneValue(parsedInput),
    protectedState,
    protectedStateKeys: Object.keys(protectedState),
  };

  initialState[IMMUTABLE_INPUT_STATE_KEY] = deepFreeze(envelope);
  return initialState;
}

export function getImmutableInputEnvelope(
  state: GraphState
): ImmutableInputEnvelope | null {
  const value = state[IMMUTABLE_INPUT_STATE_KEY];
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;

  const envelope = value as Partial<ImmutableInputEnvelope>;
  if (
    envelope.version !== 1 ||
    typeof envelope.rawInput !== "string" ||
    !envelope.parsedInput ||
    typeof envelope.parsedInput !== "object" ||
    !envelope.protectedState ||
    typeof envelope.protectedState !== "object" ||
    !Array.isArray(envelope.protectedStateKeys)
  ) {
    return null;
  }

  return envelope as ImmutableInputEnvelope;
}

function findChangedPath(
  current: unknown,
  expected: unknown,
  basePath: string
): string {
  if (isDeepStrictEqual(current, expected)) return "";

  if (
    current &&
    expected &&
    typeof current === "object" &&
    typeof expected === "object" &&
    !Array.isArray(current) &&
    !Array.isArray(expected)
  ) {
    const keys = new Set([
      ...Object.keys(current as Record<string, unknown>),
      ...Object.keys(expected as Record<string, unknown>),
    ]);

    for (const key of keys) {
      const changedPath = findChangedPath(
        (current as Record<string, unknown>)[key],
        (expected as Record<string, unknown>)[key],
        `${basePath}.${key}`
      );
      if (changedPath) return changedPath;
    }
  }

  if (Array.isArray(current) && Array.isArray(expected)) {
    const maxLength = Math.max(current.length, expected.length);
    for (let index = 0; index < maxLength; index += 1) {
      const changedPath = findChangedPath(
        current[index],
        expected[index],
        `${basePath}[${index}]`
      );
      if (changedPath) return changedPath;
    }
  }

  return basePath;
}

export function assertImmutableInputIntegrity(
  state: GraphState,
  nodeLabel: string
) {
  const envelope = getImmutableInputEnvelope(state);
  if (!envelope) return;

  for (const stateKey of envelope.protectedStateKeys) {
    const changedPath = findChangedPath(
      state[stateKey],
      envelope.protectedState[stateKey],
      stateKey
    );
    if (changedPath) {
      throw new ImmutableInputViolationError(
        nodeLabel,
        changedPath,
        "change or delete"
      );
    }

    deepFreeze(state[stateKey]);
  }

  deepFreeze(envelope);
}

export function assertNoImmutableInputWrites(
  state: GraphState,
  updates: GraphState,
  nodeLabel: string
) {
  const envelope = getImmutableInputEnvelope(state);
  if (!envelope) return;

  const protectedKeys = new Set(envelope.protectedStateKeys);
  for (const updateKey of Object.keys(updates)) {
    if (updateKey === IMMUTABLE_INPUT_STATE_KEY) {
      throw new ImmutableInputViolationError(
        nodeLabel,
        "input envelope",
        "overwrite"
      );
    }
    if (protectedKeys.has(updateKey)) {
      throw new ImmutableInputViolationError(
        nodeLabel,
        updateKey,
        "overwrite"
      );
    }
  }
}

export function assertImmutableInputEnvelopeIntegrity(
  state: GraphState,
  expectedEnvelope: ImmutableInputEnvelope | null,
  nodeLabel: string
) {
  if (!expectedEnvelope) return;

  if (
    !Object.hasOwn(state, IMMUTABLE_INPUT_STATE_KEY) ||
    !isDeepStrictEqual(
      state[IMMUTABLE_INPUT_STATE_KEY],
      expectedEnvelope
    )
  ) {
    throw new ImmutableInputViolationError(
      nodeLabel,
      "input envelope",
      "change or delete"
    );
  }
}

export function omitImmutableInputEnvelope(
  state: GraphState | undefined
): GraphState | undefined {
  if (!state) return state;
  return Object.fromEntries(
    Object.entries(state).filter(
      ([key]) => key !== IMMUTABLE_INPUT_STATE_KEY
    )
  );
}

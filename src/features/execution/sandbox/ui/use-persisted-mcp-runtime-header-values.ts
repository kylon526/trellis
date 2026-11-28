"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  reconcileMcpRuntimeHeaderValues,
  type RuntimeMcpHeaderInput,
  type RuntimeMcpHeaderValues,
} from "./mcp-runtime-headers";

type PlaygroundEntityType = "skill" | "agent";

const MCP_HEADER_VALUES_STORAGE_PREFIX = "playground-mcp-header-values:v1";
const MCP_HEADER_VALUES_UPDATED_EVENT =
  "trellis:playground-mcp-header-values-updated";
const inMemoryHeaderValues = new Map<string, string>();

const getMcpHeaderValuesStorageKey = (
  entityType: PlaygroundEntityType,
  entityId: string
) => `${MCP_HEADER_VALUES_STORAGE_PREFIX}:${entityType}:${entityId}`;

const readSerializedMcpHeaderValues = (storageKey: string) => {
  if (typeof window === "undefined") return null;

  try {
    return (
      inMemoryHeaderValues.get(storageKey) ||
      window.localStorage.getItem(storageKey) ||
      null
    );
  } catch {
    return inMemoryHeaderValues.get(storageKey) || null;
  }
};

const parseMcpHeaderValues = (
  serializedValues: string | null
): RuntimeMcpHeaderValues => {
  if (!serializedValues) return {};

  try {
    const parsedValues: unknown = JSON.parse(serializedValues);
    if (
      !parsedValues ||
      typeof parsedValues !== "object" ||
      Array.isArray(parsedValues)
    ) {
      return {};
    }

    return Object.fromEntries(
      Object.entries(parsedValues).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string"
      )
    );
  } catch {
    return {};
  }
};

const writeMcpHeaderValues = (
  storageKey: string,
  values: RuntimeMcpHeaderValues
) => {
  if (typeof window === "undefined") return;

  const serializedValues = JSON.stringify(values);

  try {
    window.localStorage.setItem(storageKey, serializedValues);
    inMemoryHeaderValues.delete(storageKey);
  } catch {
    inMemoryHeaderValues.set(storageKey, serializedValues);
  }

  window.dispatchEvent(
    new CustomEvent(MCP_HEADER_VALUES_UPDATED_EVENT, { detail: storageKey })
  );
};

const subscribeToMcpHeaderValues = (
  storageKey: string,
  onStoreChange: () => void
) => {
  if (typeof window === "undefined") return () => {};

  const handleStorage = (event: StorageEvent) => {
    if (event.storageArea !== window.localStorage || event.key !== storageKey) {
      return;
    }

    inMemoryHeaderValues.delete(storageKey);
    onStoreChange();
  };
  const handleLocalUpdate = (event: Event) => {
    if ((event as CustomEvent<string>).detail === storageKey) {
      onStoreChange();
    }
  };

  window.addEventListener("storage", handleStorage);
  window.addEventListener(MCP_HEADER_VALUES_UPDATED_EVENT, handleLocalUpdate);

  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(MCP_HEADER_VALUES_UPDATED_EVENT, handleLocalUpdate);
  };
};

export function usePersistedMcpRuntimeHeaderValues(
  entityType: PlaygroundEntityType,
  entityId: string,
  inputs: RuntimeMcpHeaderInput[]
) {
  const storageKey = useMemo(
    () => getMcpHeaderValuesStorageKey(entityType, entityId),
    [entityId, entityType]
  );
  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      subscribeToMcpHeaderValues(storageKey, onStoreChange),
    [storageKey]
  );
  const getSnapshot = useCallback(
    () => readSerializedMcpHeaderValues(storageKey),
    [storageKey]
  );
  const serializedValues = useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => null
  );
  const persistedValues = useMemo(
    () => parseMcpHeaderValues(serializedValues),
    [serializedValues]
  );
  const values = useMemo(
    () => reconcileMcpRuntimeHeaderValues(persistedValues, inputs),
    [inputs, persistedValues]
  );

  const setValue = useCallback(
    (key: string, value: string) => {
      const nextValues = { ...values, [key]: value };
      writeMcpHeaderValues(storageKey, nextValues);
    },
    [storageKey, values]
  );

  return { values, setValue };
}

"use client";

import { useEffect, useState } from "react";
import type { ResourceKind, ResourceRelationships } from "../references";

export function useResourceRelationships(projectId: string, kind: ResourceKind, id: string, refreshToken?: unknown) {
  const [relationships, setRelationships] = useState<ResourceRelationships | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ projectId, kind, id });
    let requestVersion = 0;
    async function load() {
      const version = ++requestVersion;
      setRelationships(null);
      setError(null);
      try {
        const response = await fetch(`/api/resource-relationships?${query}`, { signal: controller.signal, cache: "no-store" });
        const data = await response.json();
        if (!response.ok || !data.relationships) throw new Error("Could not load resource relationships.");
        if (!controller.signal.aborted && version === requestVersion) setRelationships(data.relationships);
      } catch {
        if (!controller.signal.aborted && version === requestVersion) setError("Could not load resource relationships.");
      }
    }
    void load();
    const refresh = () => { void load(); };
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.removeEventListener("focus", refresh); };
  }, [projectId, kind, id, reloadKey, refreshToken]);

  return { relationships, error, refresh: () => setReloadKey(value => value + 1) };
}

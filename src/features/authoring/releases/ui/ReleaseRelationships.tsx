"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { buildProjectHref } from "@/src/features/platform";
import type { ReleaseRelationships as Relationships } from "@/src/features/apps/dependency-types";

export function ReleaseRelationships({ projectId, kind, releaseId }: { projectId: string; kind: "skill" | "agent"; releaseId: string }) {
  const [data, setData] = useState<Relationships>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    fetch(`/api/projects/${projectId}/releases/${kind}/${releaseId}/relationships`, { cache: "no-store" }).then(async response => {
      const body = await response.json(); if (!response.ok) throw new Error(body.error?.message ?? "Could not load relationships."); return body as Relationships;
    }).then(body => { if (active) { setData(body); setError(""); } }).catch(error => { if (active) setError(error.message); });
    return () => { active = false; };
  }, [projectId, kind, releaseId, refresh]);
  return <section aria-label="Release relationships" className="mt-4 space-y-3 rounded-lg border border-slate-200 p-4 text-pane-body">
    <div className="flex justify-between gap-3"><h3 className="font-semibold">Consumers and dependency versions</h3><button type="button" onClick={() => setRefresh(previous => previous + 1)}>Refresh relationships</button></div>
    {error ? <p role="alert">{error}</p> : !data ? <p role="status">Loading relationships…</p> : <>
      <p>Selected v{data.selected.selectedVersion}{data.selected.latestVersion > data.selected.selectedVersion ? ` · Newer release v${data.selected.latestVersion} available` : " · Latest release"}{data.selected.hasUnpublishedDraft ? " · Unpublished draft changes" : " · No unpublished draft changes"}</p>
      {data.dependencies.map(dependency => <p key={dependency.releaseId}>{dependency.name} · pinned v{dependency.selectedVersion}{dependency.latestVersion > dependency.selectedVersion ? ` · Newer release v${dependency.latestVersion} available` : " · Latest release"}{dependency.hasUnpublishedDraft ? " · Unpublished draft changes" : ""}</p>)}
      <h4 className="font-semibold">Used by released versions</h4>
      {!data.consumers.length && <p>No released consumers.</p>}
      <ul className="space-y-1">{data.consumers.map(consumer => <li key={`${consumer.kind}:${consumer.releaseId}`}><Link className="text-indigo-700 underline" href={`${buildProjectHref(projectId, consumer.kind === "app" ? "apps" : "agents", consumer.resourceId)}?view=releases&release=${consumer.releaseId}`}>{consumer.kind === "app" ? "App" : "Agent"}: {consumer.name} · v{consumer.version}</Link></li>)}</ul>
    </>}
  </section>;
}

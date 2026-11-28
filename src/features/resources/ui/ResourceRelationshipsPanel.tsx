"use client";

import { useResourceRelationships } from "./useResourceRelationships";
import { useId } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { confirmWorkspaceChange } from "@/src/features/authoring/workspace/unsavedChangesRegistry";
import type { ResourceKind, ResourceLink } from "../references";

export function ResourceLinks({ label, resources }: { label: string; resources: ResourceLink[] }) {
  const router = useRouter();
  return <div className="text-pane-body">
    <h3 className="text-pane-meta font-semibold text-slate-700">{label} <span className="font-normal text-slate-400">{resources.length}</span></h3>
    {resources.length === 0 ? <p className="text-slate-500">None.</p> : (
      <ul aria-label={label} className="m-0 mt-1 flex list-none flex-wrap gap-x-4 gap-y-1 p-0">
        {resources.map(resource => <li key={resource.id}>
          {resource.href ? <Link href={resource.href} className="font-medium text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-500" onClick={async event => {
            event.preventDefault();
            await confirmWorkspaceChange(() => { router.push(resource.href); });
          }}>{resource.name}</Link> : resource.name}
          {resource.missing ? <span className="ml-1 text-rose-700">(Missing reference)</span> : null}
        </li>)}
      </ul>
    )}
  </div>;
}

function RelationshipGroup({ label, resources }: { label: string; resources: ResourceLink[] }) {
  const router = useRouter();
  return <div className="grid min-w-0 gap-1 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-3">
    <h3 className="text-pane-meta font-semibold text-slate-700">{label} <span className="font-normal text-slate-400">{resources.length}</span></h3>
    {resources.length === 0 ? <span className="text-slate-400">None</span> : (
      <ul aria-label={label} className="m-0 flex min-w-0 list-none flex-wrap gap-x-3 gap-y-1 p-0">
        {resources.map(resource => <li key={resource.id}>
          {resource.href ? <Link href={resource.href} className="font-medium text-[var(--entity-700)] underline decoration-[var(--entity-200)] underline-offset-2 hover:decoration-[var(--entity-500)]" onClick={async event => {
            event.preventDefault();
            await confirmWorkspaceChange(() => { router.push(resource.href); });
          }}>{resource.name}</Link> : resource.name}
          {resource.missing ? <span className="ml-1 text-rose-700">(Missing reference)</span> : null}
        </li>)}
      </ul>
    )}
  </div>;
}

export function ResourceRelationshipsPanel({ projectId, kind, id, showSaveImpact = false, refreshToken }: {
  projectId: string; kind: ResourceKind; id: string; showSaveImpact?: boolean; refreshToken?: unknown;
}) {
  const { relationships, error, refresh } = useResourceRelationships(projectId, kind, id, refreshToken);
  const descriptionId = useId();

  return <section aria-label="Live resource relationships" aria-describedby={descriptionId} className="rounded-[10px] border border-slate-200 bg-white text-pane-body shadow-[0_1px_2px_rgba(15,23,42,.04)]">
    <p id={descriptionId} className="sr-only">Current saved references, including disconnected graph nodes.</p>
    <div className="flex items-center gap-2 border-b border-slate-100 py-1.5 pl-3 pr-1.5">
      <h2 className="text-pane-meta font-semibold text-slate-900">Live relationships</h2>
      <button type="button" aria-label="Refresh relationships" title="Refresh relationships" className="ml-auto grid h-7 w-7 place-items-center rounded-[7px] text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)]" onClick={refresh}>
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
    <div className="grid gap-2 px-3 py-2.5">
      {error ? <p role="alert" className="text-red-700">{error} Use Refresh relationships to retry.</p> : !relationships ? (
        <p role="status" className="text-slate-500">Loading relationships...</p>
      ) : <>
        {kind === "skill" ? <><RelationshipGroup label="Uses MCP Servers" resources={relationships.servers} /></> : <RelationshipGroup label="Used by Skills" resources={relationships.skills} />}
        <RelationshipGroup label="Used by Agents" resources={relationships.agents} />
      </>}
    </div>
    {showSaveImpact && <p role="note" aria-label="Save impact" className="flex items-start gap-1.5 border-t border-amber-100 bg-amber-50 px-3 py-2 text-pane-meta text-amber-800 rounded-b-[10px]">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{relationships ? <>
        Saving applies changes immediately to this live resource and affects {kind !== "skill" && <>{relationships.skills.length} Skill{relationships.skills.length === 1 ? "" : "s"} and </>}
        {relationships.agents.length} Agent{relationships.agents.length === 1 ? "" : "s"}.
      </> : <>Saving applies changes immediately. {error ? "Consumer impact is unavailable; refresh relationships to retry." : "Loading affected consumers..."}</>}</span>
    </p>}
  </section>;
}

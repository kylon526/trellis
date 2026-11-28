"use client";

import { ConfirmationDialog } from "@/src/components/ui/ConfirmationDialog";
import { ResourceLinks } from "./ResourceRelationshipsPanel";
import { useResourceRelationships } from "./useResourceRelationships";
import type { ResourceKind } from "../references";

export function ResourceDeleteDialog({ projectId, kind, id, name, label, onClose, onConfirm }: {
  projectId: string; kind: ResourceKind; id: string; name: string; label: string;
  onClose: () => void; onConfirm: () => Promise<void>;
}) {
  const { relationships, error, refresh } = useResourceRelationships(projectId, kind, id);
  const consumers = kind === "skill" ? relationships?.agents : relationships?.skills;
  const blocked = !consumers || consumers.length > 0;
  return <ConfirmationDialog title={`Delete ${label} "${name}"?`}
    description="This permanently removes the resource from this project. This action cannot be undone."
    confirmLabel={`Delete ${label}`} confirmDisabled={blocked}
    onClose={onClose} onConfirm={async () => {
      if (blocked) return;
      try { await onConfirm(); } catch (error) { refresh(); throw error; }
    }}>
    {error ? <p role="alert">{error} Deletion is unavailable until references can be checked.</p> : !relationships ? <p role="status">Checking current references...</p> : consumers && consumers.length > 0 ? <>
      <p className="mb-2">Deletion blocked. Remove references from these consumers before deleting.</p>
      <ResourceLinks label={kind === "skill" ? "Blocking Agents" : "Blocking Skills"} resources={consumers} />
    </> : <p>No consumers reference this resource.</p>}
    <button type="button" className="mt-3 underline" onClick={refresh}>Refresh references</button>
  </ConfirmationDialog>;
}

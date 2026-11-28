"use client";
import { useId, useRef, useState } from "react";
import { Bot, KeyRound, Loader2, Network, TriangleAlert, X } from "lucide-react";
import { AppButton } from "@/src/components/ui/AppButton";
import { ModalPortal } from "@/src/components/ui/ModalPortal";
import {
  DIALOG_BODY_CLASS, DIALOG_CLOSE_BUTTON_CLASS, DIALOG_DESCRIPTION_CLASS, DIALOG_ERROR_CLASS, DIALOG_FOOTER_CLASS,
  DIALOG_HEADER_CLASS, DIALOG_OVERLAY_CLASS, DIALOG_PANEL_CLASS, DIALOG_TITLE_CLASS,
} from "@/src/components/ui/dialogStyles";
import { CONFIG_LABEL_CLASS, CONFIG_LABEL_HINT_CLASS, configControlClass } from "@/src/features/authoring/workspace/ui/SettingsForm";
import { WORKSPACE_ENTITY_THEME } from "@/src/features/authoring/workspace/ui/workspaceEntityTheme";
import type { KeyInventory } from "../types";
import { formatInstant } from "../retirement";
import { appRequest } from "./api";
import { useModalDialog } from "./useModalDialog";

const EXPIRY_PRESETS = [
  { value: "1d", label: "1 day" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "custom", label: "Custom" },
  { value: "none", label: "No expiry" },
] as const;
type ExpiryPreset = typeof EXPIRY_PRESETS[number]["value"];
const DEFAULT_EXPIRY_PRESET: ExpiryPreset = "30d";
const DAY_MS = 86_400_000;
const STATUS_SUFFIX = { published: "", retiring: " · retiring", retired: " · retired" } as const;
const ENTRY_POINT_GROUPS = [
  { kind: "agent", label: "Agents", icon: <Bot aria-hidden="true" /> },
  { kind: "skill", label: "Skills", icon: <Network aria-hidden="true" /> },
] as const;

/** The expiry a preset resolves to from `now`; `null` means the key never expires, `undefined` an unusable custom value. */
function resolveExpiry(preset: ExpiryPreset, custom: string, now = new Date()): Date | null | undefined {
  switch (preset) {
    case "1d": return new Date(now.getTime() + DAY_MS);
    case "7d": return new Date(now.getTime() + 7 * DAY_MS);
    case "30d": return new Date(now.getTime() + 30 * DAY_MS);
    case "90d": return new Date(now.getTime() + 90 * DAY_MS);
    case "none": return null;
    case "custom": {
      const instant = custom ? new Date(custom) : undefined;
      return instant && Number.isFinite(instant.getTime()) ? instant : undefined;
    }
  }
}

type InventoryApp = KeyInventory["apps"][number];

/** The release a new key defaults to: the requested one, else the newest Published release. */
function defaultRelease(app: InventoryApp | undefined, requested?: string) {
  if (!app) return "";
  if (requested && app.releases.some(release => release.id === requested)) return requested;
  return (app.releases.find(release => release.status === "published") ?? app.releases[0])?.id ?? "";
}

/**
 * Modal that issues a production key for one App release. Grants and expiry are
 * fixed at issuance; issuance is open only while the release is Published.
 */
export function ProductionKeyDialog({ projectId, apps, initialAppId, initialReleaseId, onIssued, onCancel }: {
  projectId: string; apps: InventoryApp[]; initialAppId?: string; initialReleaseId?: string;
  onIssued: (issued: { label: string; credential: string }) => void; onCancel: () => void;
}) {
  const releasable = apps.filter(app => app.releases.length > 0);
  const [appId, setAppId] = useState(() => releasable.find(app => app.id === initialAppId)?.id ?? releasable[0]?.id ?? "");
  const app = releasable.find(candidate => candidate.id === appId);
  const [releaseId, setReleaseId] = useState(() => defaultRelease(app, initialReleaseId));
  const release = app?.releases.find(candidate => candidate.id === releaseId);
  const [label, setLabel] = useState("");
  const [grants, setGrants] = useState<string[]>([]);
  const [expiryPreset, setExpiryPreset] = useState<ExpiryPreset>(DEFAULT_EXPIRY_PRESET);
  const [customExpiry, setCustomExpiry] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useModalDialog(dialogRef, { onClose: onCancel, closeDisabled: busy });
  // Re-evaluated on each render; presets are recomputed at submission and the server rejects past expiries.
  const expiry = resolveExpiry(expiryPreset, customExpiry);
  const expiryProblem = expiryPreset !== "custom" || !customExpiry ? "" : !expiry ? "Enter a valid date and time." : expiry.getTime() <= Date.now() ? "Choose a future date and time." : "";
  const selectApp = (id: string) => {
    setAppId(id); setReleaseId(defaultRelease(releasable.find(candidate => candidate.id === id))); setGrants([]);
  };

  return <ModalPortal><div className={`${DIALOG_OVERLAY_CLASS} z-[130]`}>
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId} tabIndex={-1}
      style={WORKSPACE_ENTITY_THEME.keys.style} className={`${DIALOG_PANEL_CLASS} max-w-[37rem] focus:outline-none`}>
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={async event => {
    event.preventDefault();
    const expiresAt = resolveExpiry(expiryPreset, customExpiry);
    if (!app || !release || expiresAt === undefined || expiryProblem) return;
    setBusy(true); setError("");
    try {
      const result = await appRequest<{ credential: string }>(`/api/projects/${projectId}/apps/${app.id}/releases/${release.id}/keys`, { method: "POST",
        body: JSON.stringify({ label, allowedEntryPointIds: grants, expiresAt: expiresAt ? expiresAt.toISOString() : null }) });
      onIssued({ label, credential: result.credential });
    } catch (error) { setError(error instanceof Error ? error.message : "Could not issue production access."); }
    finally { setBusy(false); }
  }}>
    <div className={DIALOG_HEADER_CLASS}>
      <div className="min-w-0 flex-1">
        <h2 id={titleId} className={DIALOG_TITLE_CLASS}>Issue production key</h2>
        <p id={descriptionId} className={DIALOG_DESCRIPTION_CLASS}>Authorizes calls to the permitted entry points of a single App release.</p>
      </div>
      <button type="button" className={DIALOG_CLOSE_BUTTON_CLASS} disabled={busy} onClick={onCancel} aria-label="Close issue production key dialog"><X aria-hidden="true" /></button>
    </div>
    <div className={DIALOG_BODY_CLASS}>
    {error && <p role="alert" className={DIALOG_ERROR_CLASS}>{error}</p>}

    {!releasable.length ? <p role="note" className="rounded-[9px] border border-dashed border-slate-300 bg-white px-3 py-2.5 text-pane-meta text-slate-600">
      Create an App release before issuing production keys.
    </p> : <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block min-w-0"><span className={CONFIG_LABEL_CLASS}>App</span>
          <select className={configControlClass()} value={appId} onChange={event => selectApp(event.target.value)}>
            {releasable.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name || "Untitled App"}</option>)}
          </select></label>
        <label className="block min-w-0"><span className={CONFIG_LABEL_CLASS}>Release</span>
          <select className={configControlClass()} value={releaseId} onChange={event => { setReleaseId(event.target.value); setGrants([]); }}>
            {app?.releases.map(candidate => <option key={candidate.id} value={candidate.id}>v{candidate.version}{STATUS_SUFFIX[candidate.status]}</option>)}
          </select></label>
      </div>

      {release && release.status !== "published" ? <p role="note" className="rounded-[9px] border border-dashed border-slate-300 bg-white px-3 py-2.5 text-pane-meta text-slate-600">
        {release.status === "retiring"
          ? "Issuing production keys is blocked while this release is retiring. You can still revoke keys, or cancel retirement from the App’s release to reopen issuance."
          : "This release is retired. It cannot receive production keys."}
      </p> : release && <>
        <label className="block max-w-sm"><span className={CONFIG_LABEL_CLASS}>Production key label</span>
          <input className={configControlClass()} required maxLength={200} value={label} placeholder="e.g. Billing service" onChange={event => setLabel(event.target.value)} /></label>
        <fieldset>
          <legend className={CONFIG_LABEL_CLASS}>Permitted entry points</legend>
          <div className="grid gap-2.5">{ENTRY_POINT_GROUPS.map(group => {
            const points = release.entry_points.filter(point => point.kind === group.kind);
            return points.length > 0 && <fieldset key={group.kind}>
              <legend className="mb-1.5 inline-flex items-center gap-1.5 text-pane-meta font-semibold text-slate-600 [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:text-slate-400">{group.icon}{group.label}</legend>
              <div className="flex flex-wrap gap-1.5">{points.map(({ id }) => <label key={id}
                className="inline-flex cursor-pointer items-center gap-2 rounded-[7px] border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-pane-meta text-slate-800 has-[:checked]:border-[var(--entity-300)] has-[:checked]:bg-[var(--entity-50)]">
                <input type="checkbox" className="h-3.5 w-3.5 accent-[var(--entity-600)]" checked={grants.includes(id)}
                  onChange={event => setGrants(previous => event.target.checked ? [...previous, id] : previous.filter(grant => grant !== id))} />{id}
              </label>)}</div>
            </fieldset>;
          })}</div>
        </fieldset>
        <fieldset>
          <legend className={CONFIG_LABEL_CLASS}>Expiration</legend>
          <div className="flex flex-wrap gap-1.5">{EXPIRY_PRESETS.map(preset => <label key={preset.value}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border border-slate-200 bg-white px-2 py-1.5 text-pane-meta text-slate-800 has-[:checked]:border-[var(--entity-300)] has-[:checked]:bg-[var(--entity-50)]">
            <input type="radio" name="production-key-expiry" className="h-3.5 w-3.5 accent-[var(--entity-600)]" value={preset.value}
              checked={expiryPreset === preset.value} onChange={() => setExpiryPreset(preset.value)} />{preset.label}
          </label>)}</div>
          {expiryPreset === "custom" && <label className="mt-2.5 block max-w-sm"><span className={CONFIG_LABEL_CLASS}>Expiry date and time <span className={CONFIG_LABEL_HINT_CLASS}>local time</span></span>
            <input type="datetime-local" required className={configControlClass()} value={customExpiry} onChange={event => setCustomExpiry(event.target.value)} /></label>}
          {expiryPreset === "none"
            ? <p role="alert" className="mt-2.5 flex max-w-[68ch] gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-pane-meta text-amber-900">
              <TriangleAlert aria-hidden="true" className="mt-px h-4 w-4 shrink-0 text-amber-600" />
              <span>This key will work until someone revokes it or the release is retired. A leaked key that never expires stays usable indefinitely, so prefer an expiry and issue a new key before it lapses.</span>
            </p>
            : <p aria-live="polite" className={`mt-1.5 text-pane-meta ${expiryProblem ? "text-red-700" : "text-slate-500"}`}>
              {expiryProblem || (expiry ? <>Expires <span className="font-semibold text-slate-700">{formatInstant(expiry)}</span></> : "Choose a date and time.")}
            </p>}
        </fieldset>
      </>}
    </>}
    </div>

    <div className={DIALOG_FOOTER_CLASS}>
      <AppButton tone="secondary" disabled={busy} onClick={onCancel}>Cancel</AppButton>
      {release?.status === "published" && <AppButton type="submit" tone="solid" disabled={busy || !grants.length || expiry === undefined || !!expiryProblem}>
        {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : <KeyRound aria-hidden="true" />}Issue production key
      </AppButton>}
    </div>
  </form>
    </div>
  </div></ModalPortal>;
}

"use client";

import { useState } from "react";
import { AlertTriangle, Loader2, X } from "lucide-react";
import { ResourceLinks, useResourceRelationships } from "@/src/features/resources/ui";
import { AppButton } from "@/src/components/ui/AppButton";
import { DeleteImpact } from "@/src/components/ui/DeleteImpact";
import { ModalPortal } from "@/src/components/ui/ModalPortal";
import {
  DIALOG_BODY_CLASS,
  DIALOG_CALLOUT_CLASS,
  DIALOG_CLOSE_BUTTON_CLASS,
  DIALOG_DANGER_ICON_CLASS,
  DIALOG_DESCRIPTION_CLASS,
  DIALOG_ERROR_CLASS,
  DIALOG_FOOTER_CLASS,
  DIALOG_HEADER_CLASS,
  DIALOG_INPUT_CLASS,
  DIALOG_LABEL_CLASS,
  DIALOG_OVERLAY_CLASS,
  DIALOG_PANEL_CLASS,
  DIALOG_TEXT_BUTTON_CLASS,
  DIALOG_TITLE_CLASS,
} from "@/src/components/ui/dialogStyles";

export function SkillDeleteDialog({
  skillName,
  projectId,
  skillId,
  isDeleting,
  errorMessage,
  onClose,
  onConfirm,
}: {
  skillName: string;
  projectId: string;
  skillId: string;
  isDeleting: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}) {
  const { relationships, error: loadError, refresh } = useResourceRelationships(projectId, "skill", skillId);
  const assignedAgents = relationships?.agents || [];
  const blocked = !relationships || assignedAgents.length > 0;
  const [confirmValue, setConfirmValue] = useState("");
  const [showDeleteDetails, setShowDeleteDetails] = useState(false);
  const isConfirmValid = confirmValue.trim() === skillName;
  const impactItems = assignedAgents.length > 0
    ? [{ key: "agents", label: "Blocking Agents", count: assignedAgents.length, entities: assignedAgents }]
    : [];

  return (
    <ModalPortal>
      <div
        data-testid="skill-delete-dialog"
        className={`${DIALOG_OVERLAY_CLASS} z-[200]`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="skill-delete-title"
      >
      <div className={`${DIALOG_PANEL_CLASS} max-w-2xl`}>
        <div className={DIALOG_HEADER_CLASS}>
          <span aria-hidden="true" className={DIALOG_DANGER_ICON_CLASS}>
            <AlertTriangle />
          </span>
          <div className="min-w-0 flex-1 pt-1">
            <h2 id="skill-delete-title" className={DIALOG_TITLE_CLASS}>
              Delete skill &quot;{skillName}&quot;?
            </h2>
            <p className={DIALOG_DESCRIPTION_CLASS}>
              This permanently removes the selected skill from the project.
              This action cannot be undone.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className={DIALOG_CLOSE_BUTTON_CLASS}
            aria-label="Close delete dialog"
          >
            <X aria-hidden="true" />
          </button>
        </div>

        <div className={DIALOG_BODY_CLASS}>
          <DeleteImpact
            summary={relationships ? `${assignedAgents.length} blocking Agent${assignedAgents.length === 1 ? "" : "s"}.` : "Checking current references..."}
            items={impactItems}
            emptyMessage={relationships ? "This Skill is not currently assigned to any Agents." : "Loading current Agent references..."}
            showDetails={showDeleteDetails}
            onToggleDetails={() => setShowDeleteDetails((current) => !current)}
            toggleTestId="skill-delete-toggle-details"
            renderDetails={(item) => showDeleteDetails ? (
              <div className="mt-2.5">
                <ResourceLinks label="Blocking Agents" resources={item.entities} />
              </div>
            ) : null}
          />

          {assignedAgents.length > 0 && <p role="alert" className={`${DIALOG_CALLOUT_CLASS} border-amber-200 bg-amber-50 text-amber-900`}>Deletion blocked. Remove this Skill from the linked Agents before deleting.</p>}
          {loadError && <p role="alert" className={DIALOG_ERROR_CLASS}>{loadError} Deletion is unavailable until references can be checked.</p>}
          <button type="button" className={DIALOG_TEXT_BUTTON_CLASS} onClick={refresh}>Refresh references</button>

          {errorMessage ? (
            <div className={DIALOG_ERROR_CLASS} role="alert">
              {errorMessage}
            </div>
          ) : null}

          <div>
            <label htmlFor="skill-delete-confirm-input" className={DIALOG_LABEL_CLASS}>
              Type <span className="font-mono">{skillName}</span> to confirm
            </label>
            <input
              data-testid="skill-delete-confirm"
              id="skill-delete-confirm-input"
              type="text"
              value={confirmValue}
              onChange={(event) => setConfirmValue(event.target.value)}
              className={`${DIALOG_INPUT_CLASS} h-[34px]`}
              placeholder={skillName}
              autoFocus
            />
          </div>
        </div>

        <div className={DIALOG_FOOTER_CLASS}>
          <AppButton
            data-testid="skill-delete-cancel"
            onClick={onClose}
            disabled={isDeleting}
            tone="secondary"
          >
            Cancel
          </AppButton>
          <AppButton
            data-testid="skill-delete-submit"
            onClick={async () => {
              if (!isConfirmValid || blocked || isDeleting) return;
              await onConfirm();
              refresh();
            }}
            disabled={!isConfirmValid || blocked || isDeleting}
            tone="danger"
          >
            {isDeleting ? (
              <>
                <Loader2 aria-hidden="true" className="animate-spin" /> Deleting...
              </>
            ) : (
              "Delete Permanently"
            )}
          </AppButton>
        </div>
      </div>
      </div>
    </ModalPortal>
  );
}

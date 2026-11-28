"use client";

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle, Loader2, X } from "lucide-react";
import { ModalPortal } from "@/src/components/ui/ModalPortal";
import { DeleteImpact } from "@/src/components/ui/DeleteImpact";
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
  DIALOG_TITLE_CLASS,
} from "@/src/components/ui/dialogStyles";
import { AppButton } from "@/src/components/ui/AppButton";
import type {
  DeleteEntityType,
  DeletePreview,
} from "@/src/features/platform/delete-impact";

const DELETE_ENDPOINTS: Record<DeleteEntityType, string> = {
  organization: "organizations",
  project: "projects",
};

function AnimatedHeight({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const isFirstRenderRef = useRef(true);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content) return;

    const targetHeight = open ? `${content.scrollHeight}px` : "0px";

    if (isFirstRenderRef.current) {
      container.style.height = open ? "auto" : "0px";
      container.style.opacity = open ? "1" : "0";
      container.style.overflow = "hidden";
      isFirstRenderRef.current = false;
      return;
    }

    const currentHeight = `${container.getBoundingClientRect().height}px`;
    if (currentHeight === targetHeight) {
      container.style.height = open ? "auto" : "0px";
      container.style.opacity = open ? "1" : "0";
      return;
    }

    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
    }

    container.style.height = currentHeight;
    container.style.opacity = open ? "0" : "1";
    container.style.overflow = "hidden";

    animationFrameRef.current = requestAnimationFrame(() => {
      container.style.transition =
        "height 300ms cubic-bezier(0.16, 1, 0.3, 1), opacity 220ms ease-out";
      container.style.height = targetHeight;
      container.style.opacity = open ? "1" : "0";
    });

    const handleTransitionEnd = (event: TransitionEvent) => {
      if (event.propertyName !== "height") return;
      container.style.transition = "";
      container.style.height = open ? "auto" : "0px";
    };

    container.addEventListener("transitionend", handleTransitionEnd);

    return () => {
      container.removeEventListener("transitionend", handleTransitionEnd);
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
    };
  }, [open]);

  return (
    <div ref={containerRef}>
      <div ref={contentRef}>{children}</div>
    </div>
  );
}

export interface EntityDeleteDialogProps {
  entityType: DeleteEntityType;
  entityLabel: string;
  entityId: string;
  entityName: string;
  onClose: () => void;
  onDelete: (id: string) => Promise<void>;
}

export function EntityDeleteDialog({
  entityType,
  entityLabel,
  entityId,
  entityName,
  onClose,
  onDelete,
}: EntityDeleteDialogProps) {
  const [deletePreview, setDeletePreview] = useState<DeletePreview | null>(null);
  const [confirmValue, setConfirmValue] = useState("");
  const [showDeleteDetails, setShowDeleteDetails] = useState(false);
  const [isLoadingPreview, setIsLoadingPreview] = useState(true);
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const deleteImpactItems = useMemo(
    () => deletePreview?.details.filter((group) => group.count > 0) || [],
    [deletePreview]
  );
  const isConfirmValid =
    !!deletePreview && confirmValue.trim() === deletePreview.entityName;

  useEffect(() => {
    let isActive = true;

    const loadDeletePreview = async () => {
      try {
        setDeletePreview(null);
        setConfirmValue("");
        setShowDeleteDetails(false);
        setErrorMessage(null);
        setIsLoadingPreview(true);
        const res = await fetch(
          `/api/${DELETE_ENDPOINTS[entityType]}/${entityId}`
        );
        const data = (await res.json()) as {
          error?: string;
          deletePreview?: DeletePreview;
        };

        if (!res.ok || !data.deletePreview) {
          throw new Error(data.error || "Failed to load delete preview");
        }

        if (isActive) setDeletePreview(data.deletePreview);
      } catch (error) {
        if (!isActive) return;
        setErrorMessage(
          error instanceof Error
            ? error.message
            : `Failed to load ${entityLabel.toLowerCase()} delete preview`
        );
      } finally {
        if (isActive) setIsLoadingPreview(false);
      }
    };

    void loadDeletePreview();

    return () => {
      isActive = false;
    };
  }, [entityId, entityLabel, entityType]);

  const handleDelete = async () => {
    if (!isConfirmValid || isDeleting) return;

    try {
      setIsDeleting(true);
      setErrorMessage(null);
      await onDelete(entityId);
      onClose();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : `Failed to delete ${entityLabel.toLowerCase()}`
      );
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <ModalPortal>
      <div
        data-testid="entity-delete-dialog"
        className={`${DIALOG_OVERLAY_CLASS} z-[140]`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="entity-delete-title"
      >
      <div className={`${DIALOG_PANEL_CLASS} max-w-2xl`}>
        <div className={DIALOG_HEADER_CLASS}>
          <span aria-hidden="true" className={DIALOG_DANGER_ICON_CLASS}>
            <AlertTriangle />
          </span>
          <div className="min-w-0 flex-1 pt-1">
            <h2 id="entity-delete-title" className={DIALOG_TITLE_CLASS}>
              Delete {entityLabel} &quot;{entityName}&quot;?
            </h2>
            <p className={DIALOG_DESCRIPTION_CLASS}>
              This permanently removes the selected {entityLabel.toLowerCase()}{" "}
              and every child entity it owns. This action cannot be undone.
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
          {isLoadingPreview ? (
            <p role="status" className={`${DIALOG_CALLOUT_CLASS} flex items-center gap-2 border-slate-200 bg-slate-50 text-slate-600`}>
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
              Loading delete impact...
            </p>
          ) : errorMessage ? (
            <div role="alert" className={DIALOG_ERROR_CLASS}>
              {errorMessage}
            </div>
          ) : deletePreview ? (
            <>
              <DeleteImpact
                summary={`${deletePreview.impact.totalDescendants} descendant${deletePreview.impact.totalDescendants === 1 ? "" : "s"} will be removed.`}
                items={deleteImpactItems}
                emptyMessage={`No child entities are attached to this ${entityLabel.toLowerCase()}.`}
                showDetails={showDeleteDetails}
                onToggleDetails={() => setShowDeleteDetails((current) => !current)}
                toggleTestId="entity-delete-toggle-details"
                renderDetails={(item) => (
                  <AnimatedHeight open={showDeleteDetails}>
                    <ul
                      className={`m-0 grid list-none gap-1.5 p-0 transition-[margin,opacity] duration-300 ease-out ${
                        showDeleteDetails
                          ? "mt-2.5 opacity-100"
                          : "mt-0 opacity-0"
                      }`}
                    >
                      {item.entities.map((childEntity) => (
                        <li
                          key={childEntity.id}
                          className="rounded-[7px] border border-slate-200 bg-slate-50 px-2.5 py-1.5"
                        >
                          <p className="font-medium text-slate-900">
                            {childEntity.label}
                          </p>
                          {childEntity.meta ? (
                            <p className="text-pane-caption text-slate-500">
                              {childEntity.meta}
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </AnimatedHeight>
                )}
              />

              <div>
                <label htmlFor="entity-delete-confirm-input" className={DIALOG_LABEL_CLASS}>
                  Type <span className="font-mono">{deletePreview.entityName}</span> to confirm
                </label>
                <input
                  data-testid="entity-delete-confirm"
                  id="entity-delete-confirm-input"
                  type="text"
                  value={confirmValue}
                  onChange={(event) => setConfirmValue(event.target.value)}
                  className={`${DIALOG_INPUT_CLASS} h-[34px]`}
                  placeholder={deletePreview.entityName}
                  autoFocus
                />
              </div>
            </>
          ) : null}
        </div>

        <div className={DIALOG_FOOTER_CLASS}>
          <AppButton
            data-testid="entity-delete-cancel"
            onClick={onClose}
            disabled={isDeleting}
            tone="secondary"
          >
            Cancel
          </AppButton>
          <AppButton
            data-testid="entity-delete-submit"
            onClick={handleDelete}
            disabled={!isConfirmValid || isDeleting}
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

"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle, Loader2, X } from "lucide-react";
import { AppButton } from "./AppButton";
import { ModalPortal } from "./ModalPortal";
import {
  DIALOG_BODY_CLASS,
  DIALOG_CALLOUT_CLASS,
  DIALOG_CLOSE_BUTTON_CLASS,
  DIALOG_DANGER_ICON_CLASS,
  DIALOG_DESCRIPTION_CLASS,
  DIALOG_ERROR_CLASS,
  DIALOG_FOOTER_CLASS,
  DIALOG_HEADER_CLASS,
  DIALOG_OVERLAY_CLASS,
  DIALOG_PANEL_CLASS,
  DIALOG_TITLE_CLASS,
  DIALOG_WARNING_ICON_CLASS,
} from "./dialogStyles";

export interface ConfirmationDialogProps {
  intent?: "delete" | "save";
  title: string;
  description: ReactNode;
  confirmLabel: string;
  pendingLabel?: string;
  confirmDisabled?: boolean;
  children?: ReactNode;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}

export function ConfirmationDialog({
  intent = "delete",
  title,
  description,
  confirmLabel,
  pendingLabel = "Deleting...",
  confirmDisabled = false,
  children,
  onClose,
  onConfirm,
}: ConfirmationDialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isConfirmingRef = useRef(isConfirming);
  const onCloseRef = useRef(onClose);
  isConfirmingRef.current = isConfirming;
  onCloseRef.current = onClose;

  useEffect(() => {
    const previouslyFocusedElement =
      document.activeElement as HTMLElement | null;
    cancelButtonRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isConfirmingRef.current) {
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key !== "Tab") return;

      const focusableElements = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusableElements?.length) return;

      const firstElement = focusableElements[0];
      const lastElement = focusableElements[focusableElements.length - 1];

      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault();
        lastElement.focus();
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault();
        firstElement.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previouslyFocusedElement?.focus();
    };
  }, []);

  const handleConfirm = async () => {
    if (isConfirming || confirmDisabled) return;

    setIsConfirming(true);
    setErrorMessage(null);
    try {
      await onConfirm();
      onClose();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "The operation could not be completed."
      );
    } finally {
      setIsConfirming(false);
    }
  };

  return (
    <ModalPortal>
      <div className={`${DIALOG_OVERLAY_CLASS} z-[200]`}>
        <div
          ref={dialogRef}
          className={`${DIALOG_PANEL_CLASS} max-w-lg`}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
        >
          <div className={DIALOG_HEADER_CLASS}>
            <span aria-hidden="true" className={intent === "save" ? DIALOG_WARNING_ICON_CLASS : DIALOG_DANGER_ICON_CLASS}>
              <AlertTriangle />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <h2 id={titleId} className={DIALOG_TITLE_CLASS}>
                {title}
              </h2>
              <div id={descriptionId} className={DIALOG_DESCRIPTION_CLASS}>
                {description}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={isConfirming}
              className={DIALOG_CLOSE_BUTTON_CLASS}
              aria-label="Close confirmation dialog"
            >
              <X aria-hidden="true" />
            </button>
          </div>

          {children || errorMessage ? (
            <div className={DIALOG_BODY_CLASS}>
              {children ? (
                <div className={`${DIALOG_CALLOUT_CLASS} border-amber-200 bg-amber-50 text-amber-900`}>
                  {children}
                </div>
              ) : null}
              {errorMessage ? (
                <div className={DIALOG_ERROR_CLASS} role="alert">
                  {errorMessage}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="h-4 shrink-0" />
          )}

          <div className={DIALOG_FOOTER_CLASS}>
            <AppButton
              ref={cancelButtonRef}
              tone="secondary"
              onClick={onClose}
              disabled={isConfirming}
            >
              Cancel
            </AppButton>
            <AppButton
              tone={intent === "save" ? "solid" : "danger"}
              onClick={() => void handleConfirm()}
              disabled={isConfirming || confirmDisabled}
            >
              {isConfirming ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              {isConfirming ? pendingLabel : confirmLabel}
            </AppButton>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}

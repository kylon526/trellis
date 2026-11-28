"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { AppButton } from "@/src/components/ui/AppButton";
import {
  DIALOG_DESCRIPTION_CLASS,
  DIALOG_FOOTER_CLASS,
  DIALOG_HEADER_CLASS,
  DIALOG_OVERLAY_CLASS,
  DIALOG_PANEL_CLASS,
  DIALOG_TITLE_CLASS,
  DIALOG_WARNING_ICON_CLASS,
} from "@/src/components/ui/dialogStyles";
import { ModalPortal } from "@/src/components/ui/ModalPortal";

type PendingAction = () => void | Promise<void>;
// Existing handlers signal failure by throwing; handlers may also return false.
export type WorkspaceSaveHandler = () => boolean | void | Promise<boolean | void>;

type DraftEnvelope<T> = {
  draftId: string;
  savedAt: string;
  value: T;
};

export type UnsavedChangesGuard<T = unknown> = {
  isDirty: boolean;
  markDirty: (snapshot?: T) => void;
  resetDirty: (snapshot?: T) => void;
  confirmBeforeLeave: (action: PendingAction) => Promise<boolean>;
  saveDraft: (snapshot?: T) => void;
  restoreDraft: () => T | null;
  discardDraft: () => void;
  setLastSavedSnapshot: (workspace: T) => void;
  setCurrentSnapshot: (workspace: T) => void;
  registerSaveHandler: (handler: WorkspaceSaveHandler | null) => () => void;
  modal: React.ReactNode;
};

type UseUnsavedChangesGuardOptions = {
  draftKey: string;
  draftId?: string;
  onDiscard?: () => void;
};

const normalizeSnapshot = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map(normalizeSnapshot);
  }

  if (!value || typeof value !== "object") {
    return value;
  }

  const source = value as Record<string, unknown>;
  return Object.keys(source)
    .filter((key) => key !== "active")
    .sort()
    .reduce<Record<string, unknown>>((normalized, key) => {
      const item = source[key];
      if (typeof item !== "function") {
        normalized[key] = normalizeSnapshot(item);
      }
      return normalized;
    }, {});
};

export const serializeWorkspaceSnapshot = (value: unknown) =>
  JSON.stringify(normalizeSnapshot(value));

export function useUnsavedChangesGuard<T = unknown>({
  draftKey,
  draftId = draftKey,
  onDiscard,
}: UseUnsavedChangesGuardOptions): UnsavedChangesGuard<T> {
  const [isDirty, setIsDirty] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const currentSnapshotRef = useRef<T | null>(null);
  const lastSavedSerializedRef = useRef<string | null>(null);
  const pendingActionRef = useRef<PendingAction | null>(null);
  const confirmResolveRef = useRef<((value: boolean) => void) | null>(null);
  const confirmRejectRef = useRef<((reason?: unknown) => void) | null>(null);
  const saveHandlerRef = useRef<WorkspaceSaveHandler | null>(null);
  const allowNextPopRef = useRef(false);

  const writeDraft = useCallback(
    (snapshot: T) => {
      if (typeof window === "undefined") return;

      const draft: DraftEnvelope<T> = {
        draftId,
        savedAt: new Date().toISOString(),
        value: snapshot,
      };
      window.localStorage.setItem(draftKey, JSON.stringify(draft));
    },
    [draftId, draftKey]
  );

  const saveDraft = useCallback(
    (snapshot?: T) => {
      const nextSnapshot = snapshot ?? currentSnapshotRef.current;
      if (!nextSnapshot) return;
      currentSnapshotRef.current = nextSnapshot;
      writeDraft(nextSnapshot);
    },
    [writeDraft]
  );

  const restoreDraft = useCallback((): T | null => {
    if (typeof window === "undefined") return null;

    try {
      const rawDraft = window.localStorage.getItem(draftKey);
      if (!rawDraft) return null;
      const draft = JSON.parse(rawDraft) as DraftEnvelope<T>;
      if (!draft || draft.draftId !== draftId) return null;
      currentSnapshotRef.current = draft.value;
      return draft.value;
    } catch {
      return null;
    }
  }, [draftId, draftKey]);

  const discardDraft = useCallback(() => {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(draftKey);
    }
    setIsDirty(false);
    onDiscard?.();
  }, [draftKey, onDiscard]);

  const updateDirtyState = useCallback((snapshot: T) => {
    currentSnapshotRef.current = snapshot;
    const currentSerialized = serializeWorkspaceSnapshot(snapshot);
    setIsDirty(
      Boolean(
        lastSavedSerializedRef.current &&
        currentSerialized !== lastSavedSerializedRef.current
      )
    );
  }, []);

  const setCurrentSnapshot = useCallback(
    (workspace: T) => {
      updateDirtyState(workspace);
    },
    [updateDirtyState]
  );

  const markDirty = useCallback(
    (snapshot?: T) => {
      const nextSnapshot = snapshot ?? currentSnapshotRef.current;
      if (!nextSnapshot) {
        setIsDirty(true);
        return;
      }

      currentSnapshotRef.current = nextSnapshot;
      const currentSerialized = serializeWorkspaceSnapshot(nextSnapshot);
      const isChanged =
        !lastSavedSerializedRef.current ||
        currentSerialized !== lastSavedSerializedRef.current;
      setIsDirty(isChanged);
      if (isChanged) {
        writeDraft(nextSnapshot);
      } else if (typeof window !== "undefined") {
        window.localStorage.removeItem(draftKey);
      }
    },
    [draftKey, writeDraft]
  );

  const resetDirty = useCallback(
    (snapshot?: T) => {
      const nextSnapshot = snapshot ?? currentSnapshotRef.current;
      if (nextSnapshot) {
        currentSnapshotRef.current = nextSnapshot;
        lastSavedSerializedRef.current =
          serializeWorkspaceSnapshot(nextSnapshot);
      }
      if (typeof window !== "undefined") {
        window.localStorage.removeItem(draftKey);
      }
      setIsDirty(false);
    },
    [draftKey]
  );

  const setLastSavedSnapshot = useCallback((workspace: T) => {
    currentSnapshotRef.current = workspace;
    lastSavedSerializedRef.current = serializeWorkspaceSnapshot(workspace);
    setIsDirty(false);
  }, []);

  const runPendingAction = useCallback(async () => {
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    setIsModalOpen(false);
    const resolve = confirmResolveRef.current;
    const reject = confirmRejectRef.current;
    try {
      if (action) {
        await action();
      }
      resolve?.(true);
    } catch (error) {
      reject?.(error);
    } finally {
      confirmResolveRef.current = null;
      confirmRejectRef.current = null;
    }
  }, []);

  const confirmBeforeLeave = useCallback(
    async (action: PendingAction) => {
      if (!isDirty) {
        await action();
        return true;
      }

      if (confirmResolveRef.current) {
        return false;
      }

      pendingActionRef.current = action;
      setIsModalOpen(true);

      return new Promise<boolean>((resolve, reject) => {
        confirmResolveRef.current = resolve;
        confirmRejectRef.current = reject;
      });
    },
    [isDirty]
  );

  const registerSaveHandler = useCallback((handler: WorkspaceSaveHandler | null) => {
    saveHandlerRef.current = handler;
    return () => {
      if (saveHandlerRef.current === handler) {
        saveHandlerRef.current = null;
      }
    };
  }, []);

  const handleCancel = useCallback(() => {
    pendingActionRef.current = null;
    setIsModalOpen(false);

    if (confirmResolveRef.current) {
      confirmResolveRef.current(false);
      confirmResolveRef.current = null;
    }
    confirmRejectRef.current = null;
  }, []);

  const handleSaveAndContinue = useCallback(async () => {
    if (!saveHandlerRef.current) return;
    setIsSaving(true);
    try {
      const saved = await saveHandlerRef.current();
      if (saved === false) {
        handleCancel();
        return;
      }
      await runPendingAction();
    } finally {
      setIsSaving(false);
    }
  }, [handleCancel, runPendingAction]);

  const handleDiscardAndContinue = useCallback(async () => {
    discardDraft();
    await runPendingAction();
  }, [discardDraft, runPendingAction]);

  useEffect(() => {
    if (!isDirty || typeof window === "undefined") return;

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [isDirty]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handlePopState = () => {
      if (!isDirty || allowNextPopRef.current) {
        allowNextPopRef.current = false;
        return;
      }

      window.history.pushState(null, "", window.location.href);
      void confirmBeforeLeave(() => {
        allowNextPopRef.current = true;
        window.history.back();
      });
    };

    if (isDirty) {
      window.history.pushState(null, "", window.location.href);
      window.addEventListener("popstate", handlePopState);
    }

    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, [confirmBeforeLeave, isDirty]);

  const modal = useMemo(() => {
    if (!isModalOpen || isSaving) return null;

    return (
      <ModalPortal>
        <div
          data-testid="unsaved-changes-dialog"
          className={`${DIALOG_OVERLAY_CLASS} z-[200]`}
          role="dialog"
          aria-modal="true"
          aria-labelledby="unsaved-changes-title"
          aria-describedby="unsaved-changes-description"
        >
        <div className={`${DIALOG_PANEL_CLASS} max-w-md`}>
          <div className={`${DIALOG_HEADER_CLASS} pb-4`}>
            <span aria-hidden="true" className={DIALOG_WARNING_ICON_CLASS}>
              <AlertTriangle />
            </span>
            <div className="min-w-0 flex-1 pt-1">
              <h2 id="unsaved-changes-title" className={DIALOG_TITLE_CLASS}>
                Unsaved changes
              </h2>
              <p id="unsaved-changes-description" className={DIALOG_DESCRIPTION_CLASS}>
                You have unsaved changes in this editor. What would you like
                to do before leaving?
              </p>
            </div>
          </div>
          <div className={DIALOG_FOOTER_CLASS}>
            <AppButton
              data-testid="unsaved-changes-cancel"
              type="button"
              onClick={handleCancel}
              tone="secondary"
              className="sm:mr-auto"
            >
              Cancel
            </AppButton>
            <AppButton
              data-testid="unsaved-changes-discard"
              type="button"
              onClick={handleDiscardAndContinue}
              tone="danger-outline"
            >
              Discard changes
            </AppButton>
            <AppButton
              data-testid="unsaved-changes-save"
              type="button"
              onClick={handleSaveAndContinue}
              disabled={isSaving || !saveHandlerRef.current}
              tone="solid"
            >
              {isSaving ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
              Save and continue
            </AppButton>
          </div>
        </div>
        </div>
      </ModalPortal>
    );
  }, [
    handleCancel,
    handleDiscardAndContinue,
    handleSaveAndContinue,
    isModalOpen,
    isSaving,
  ]);

  return {
    isDirty,
    markDirty,
    resetDirty,
    confirmBeforeLeave,
    saveDraft,
    restoreDraft,
    discardDraft,
    setLastSavedSnapshot,
    setCurrentSnapshot,
    registerSaveHandler,
    modal,
  };
}

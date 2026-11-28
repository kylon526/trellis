"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Save, Sparkles, X } from "lucide-react";
import { AppButton } from "@/src/components/ui/AppButton";
import { ModalPortal } from "@/src/components/ui/ModalPortal";
import {
  DIALOG_BODY_CLASS,
  DIALOG_CLOSE_BUTTON_CLASS,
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

type EntityIdentityDialogMode = "create" | "edit";

export interface EntityIdentityDialogProps {
  mode: EntityIdentityDialogMode;
  entityLabel: string;
  initialName?: string;
  initialDescription?: string;
  descriptionPlaceholder?: string;
  requireDescription?: boolean;
  onClose: () => void;
  onSubmit: (name: string, description: string) => Promise<unknown>;
  onGenerateDescription?: (
    name: string,
    description: string
  ) => Promise<string>;
  onDeleteRequest?: () => void;
}

export function EntityIdentityDialog({
  mode,
  entityLabel,
  initialName = "",
  initialDescription = "",
  descriptionPlaceholder,
  requireDescription = false,
  onClose,
  onSubmit,
  onGenerateDescription,
  onDeleteRequest,
}: EntityIdentityDialogProps) {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [isSaving, setIsSaving] = useState(false);
  const [isGeneratingDescription, setIsGeneratingDescription] =
    useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const descriptionEditorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setName(initialName);
    setDescription(initialDescription);
    setErrorMessage(null);
    setIsSaving(false);
    setIsGeneratingDescription(false);
  }, [initialDescription, initialName, mode, entityLabel]);

  useEffect(() => {
    const editor = descriptionEditorRef.current;
    if (editor && editor.textContent !== description) {
      editor.textContent = description;
    }
  }, [description]);

  const normalizedName = useMemo(() => name.trim(), [name]);
  const normalizedDescription = useMemo(
    () => description.trim(),
    [description]
  );
  const isDirty =
    normalizedName !== initialName.trim() ||
    normalizedDescription !== initialDescription.trim();
  const hasRequiredValues = Boolean(
    normalizedName && (!requireDescription || normalizedDescription)
  );
  const canSubmit =
    mode === "create"
      ? hasRequiredValues
      : Boolean(hasRequiredValues && isDirty);

  const dialogTitle =
    mode === "create" ? `Create ${entityLabel}` : `Edit ${entityLabel} Identity`;
  const submitLabel =
    mode === "create" ? `Create ${entityLabel}` : "Save Changes";

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving || isGeneratingDescription || !canSubmit) return;

    try {
      setIsSaving(true);
      setErrorMessage(null);
      const shouldClose = await onSubmit(normalizedName, normalizedDescription);
      if (shouldClose === false) {
        return;
      }
      onClose();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : `Failed to save ${entityLabel.toLowerCase()}`
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleGenerateDescription = async () => {
    if (
      !onGenerateDescription ||
      !normalizedName ||
      isSaving ||
      isGeneratingDescription
    ) {
      return;
    }

    try {
      setIsGeneratingDescription(true);
      setErrorMessage(null);
      const generatedDescription = (
        await onGenerateDescription(normalizedName, normalizedDescription)
      ).trim();
      if (!generatedDescription) {
        throw new Error(`The generated ${entityLabel.toLowerCase()} description was empty.`);
      }
      setDescription(generatedDescription);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : `Failed to generate ${entityLabel.toLowerCase()} description`
      );
    } finally {
      setIsGeneratingDescription(false);
    }
  };

  return (
    <ModalPortal>
      <div
        data-testid="entity-identity-dialog"
        className={`${DIALOG_OVERLAY_CLASS} z-[130]`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="entity-identity-title"
      >
      <form
        data-testid="entity-identity-form"
        onSubmit={handleSubmit}
        className={`${DIALOG_PANEL_CLASS} max-w-xl`}
      >
        <div className={DIALOG_HEADER_CLASS}>
          <div className="min-w-0 flex-1">
            <h2 id="entity-identity-title" className={DIALOG_TITLE_CLASS}>
              {dialogTitle}
            </h2>
            <p className={DIALOG_DESCRIPTION_CLASS}>
              Set the title and description.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving || isGeneratingDescription}
            className={DIALOG_CLOSE_BUTTON_CLASS}
            aria-label="Close identity dialog"
          >
            <X aria-hidden="true" />
          </button>
        </div>

        <div className={DIALOG_BODY_CLASS}>
          <div>
            <label htmlFor="entity-identity-name-input" className={DIALOG_LABEL_CLASS}>
              Title
            </label>
            <input
              data-testid="entity-identity-name"
              id="entity-identity-name-input"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              className={`${DIALOG_INPUT_CLASS} h-[34px]`}
              placeholder={`Untitled ${entityLabel}`}
              autoFocus
            />
          </div>
          <div>
            <label
              id="entity-identity-description-label"
              htmlFor={
                onGenerateDescription
                  ? undefined
                  : "entity-identity-description-input"
              }
              className={DIALOG_LABEL_CLASS}
            >
              Description
            </label>
            {onGenerateDescription ? (
              <div className={`${DIALOG_INPUT_CLASS} min-h-[112px] py-2 leading-normal focus-within:border-slate-500 focus-within:ring-3 focus-within:ring-slate-200`}>
                <button
                  type="button"
                  onClick={handleGenerateDescription}
                  disabled={
                    !normalizedName || isSaving || isGeneratingDescription
                  }
                  aria-label={
                    isGeneratingDescription
                      ? `Generating ${entityLabel.toLowerCase()} description`
                      : `Generate ${entityLabel.toLowerCase()} description with AI`
                  }
                  aria-busy={isGeneratingDescription}
                  title={`Generate ${entityLabel.toLowerCase()} description with AI`}
                  className="float-right mb-2 ml-3 grid h-7 w-7 place-items-center rounded-[7px] border border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700 transition-colors hover:border-fuchsia-300 hover:bg-fuchsia-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fuchsia-500 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {isGeneratingDescription ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                </button>
                <div
                  ref={descriptionEditorRef}
                  data-testid="entity-identity-description"
                  role="textbox"
                  aria-labelledby="entity-identity-description-label"
                  aria-multiline="true"
                  aria-required={requireDescription}
                  aria-placeholder={
                    descriptionPlaceholder ||
                    `Describe this ${entityLabel.toLowerCase()}.`
                  }
                  data-placeholder={
                    descriptionPlaceholder ||
                    `Describe this ${entityLabel.toLowerCase()}.`
                  }
                  contentEditable="plaintext-only"
                  suppressContentEditableWarning
                  onInput={(event) => {
                    const nextDescription = event.currentTarget.textContent || "";
                    if (!nextDescription) {
                      event.currentTarget.replaceChildren();
                    }
                    setDescription(nextDescription);
                  }}
                  className="min-h-[88px] whitespace-pre-wrap break-words outline-none empty:before:pointer-events-none empty:before:text-slate-400 empty:before:content-[attr(data-placeholder)]"
                />
              </div>
            ) : (
              <textarea
                data-testid="entity-identity-description"
                id="entity-identity-description-input"
                rows={5}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className={`${DIALOG_INPUT_CLASS} min-h-[140px] resize-none py-2 leading-normal`}
                placeholder={
                  descriptionPlaceholder ||
                  `Describe this ${entityLabel.toLowerCase()}.`
                }
                required={requireDescription}
              />
            )}
          </div>
          {errorMessage ? (
            <div role="alert" className={DIALOG_ERROR_CLASS}>
              {errorMessage}
            </div>
          ) : null}
        </div>

        <div className={DIALOG_FOOTER_CLASS}>
          {mode === "edit" && onDeleteRequest ? (
            <AppButton
              data-testid="entity-identity-delete"
              type="button"
              onClick={onDeleteRequest}
              disabled={isSaving}
              tone="danger-outline"
              className="mr-auto"
            >
              Delete {entityLabel}
            </AppButton>
          ) : null}
          <AppButton
            data-testid="entity-identity-cancel"
            type="button"
            onClick={onClose}
            disabled={isSaving || isGeneratingDescription}
            tone="secondary"
          >
            Cancel
          </AppButton>
          <AppButton
            data-testid="entity-identity-submit"
            type="submit"
            disabled={!canSubmit || isSaving || isGeneratingDescription}
            tone="solid"
          >
            {isSaving ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : (
              <Save aria-hidden="true" />
            )}
            {isSaving ? "Saving..." : submitLabel}
          </AppButton>
        </div>
      </form>
      </div>
    </ModalPortal>
  );
}

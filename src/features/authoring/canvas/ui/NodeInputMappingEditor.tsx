"use client";

import { Pin } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  NodeInputConstantValue,
  NodeInputMappingValue,
} from "@/src/features/authoring";
import { isNodeInputConstantBinding } from "@/src/features/authoring";
import type {
  ConstantEditorKind,
  DataPinTypeDescriptor,
} from "../data-pin-definitions";

export type NodeInputTypeDescriptor = DataPinTypeDescriptor;
export type { ConstantEditorKind } from "../data-pin-definitions";
export {
  getMcpInputTypeDescriptor,
  getToolInputTypeDescriptor,
} from "../data-pin-definitions";

export const getDefaultConstantValue = (
  kind: ConstantEditorKind,
  allowedTypes?: string[]
): NodeInputConstantValue => {
  if (kind === "json" && allowedTypes?.length) {
    const firstType = allowedTypes[0];
    if (firstType === "number" || firstType === "integer") return 0;
    if (firstType === "boolean") return false;
    if (firstType === "object") return {};
    if (firstType === "array") return [];
    if (firstType === "null") return null;
    if (firstType === "string") return "";
  }
  if (kind === "number" || kind === "integer") return 0;
  if (kind === "boolean") return false;
  if (kind === "object") return {};
  if (kind === "json") return null;
  return "";
};

const getDraftValue = (
  value: NodeInputConstantValue,
  kind: ConstantEditorKind
) => {
  if (kind === "string" && typeof value === "string") return value;
  if (
    (kind === "number" || kind === "integer") &&
    typeof value === "number"
  ) {
    return String(value);
  }
  if (kind === "boolean" && typeof value === "boolean") {
    return value ? "true" : "false";
  }
  return JSON.stringify(value, null, 2) ?? "";
};

const isConstantValueCompatible = (
  value: NodeInputConstantValue,
  kind: ConstantEditorKind,
  allowedTypes?: string[]
) => {
  if (allowedTypes && allowedTypes.length > 1) {
    return allowedTypes.some((typeName) => {
      if (typeName === "null") return value === null;
      if (typeName === "array") return Array.isArray(value);
      if (typeName === "object") {
        return (
          typeof value === "object" && value !== null && !Array.isArray(value)
        );
      }
      if (typeName === "integer") return Number.isInteger(value);
      if (typeName === "number") {
        return typeof value === "number" && Number.isFinite(value);
      }
      return typeof value === typeName;
    });
  }
  if (kind === "string") return typeof value === "string";
  if (kind === "number") {
    return typeof value === "number" && Number.isFinite(value);
  }
  if (kind === "integer") return Number.isInteger(value);
  if (kind === "boolean") return typeof value === "boolean";
  if (kind === "object") {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }
  return true;
};

export const hasConstantInputBinding = (
  mapping: NodeInputMappingValue | undefined
) => {
  const bindings = Array.isArray(mapping) ? mapping : [mapping];
  return bindings.some(isNodeInputConstantBinding);
};

export const isInputMappingCompatible = (
  mapping: NodeInputMappingValue | undefined,
  descriptor: NodeInputTypeDescriptor
) => {
  const bindings = Array.isArray(mapping) ? mapping : [mapping];
  return bindings.every(
    (binding) =>
      !isNodeInputConstantBinding(binding) ||
      isConstantValueCompatible(
        binding.value,
        descriptor.constantKind,
        descriptor.allowedConstantTypes
      )
  );
};

const getCompatibilityError = (
  value: NodeInputConstantValue,
  kind: ConstantEditorKind,
  allowedTypes?: string[]
) =>
  isConstantValueCompatible(value, kind, allowedTypes)
    ? ""
    : `Stored constant is incompatible with the ${
        allowedTypes && allowedTypes.length > 1
          ? allowedTypes.join(" | ")
          : kind
      } input type.`;

const ConstantValueIcon = () => (
  <span
    aria-hidden="true"
    className="flex h-8 w-5 shrink-0 items-center justify-center text-slate-400"
  >
    <Pin className="h-3.5 w-3.5" strokeWidth={1.75} />
  </span>
);

export function ConstantValueEditor({
  inputKey,
  value,
  kind,
  allowedTypes,
  disabled,
  autoFocus,
  testId,
  onAutoFocusComplete,
  onValidityChange,
  onChange,
}: {
  inputKey: string;
  value: NodeInputConstantValue;
  kind: ConstantEditorKind;
  allowedTypes?: string[];
  disabled: boolean;
  autoFocus: boolean;
  testId: string;
  onAutoFocusComplete: () => void;
  onValidityChange: (isValid: boolean) => void;
  onChange: (value: NodeInputConstantValue) => void;
}) {
  const serializedValue = getDraftValue(value, kind);
  const [previousValue, setPreviousValue] = useState(serializedValue);
  const [draft, setDraft] = useState(serializedValue);
  const [error, setError] = useState(() =>
    getCompatibilityError(value, kind, allowedTypes)
  );
  const isCompatible = isConstantValueCompatible(value, kind, allowedTypes);

  if (serializedValue !== previousValue) {
    setPreviousValue(serializedValue);
    setDraft(serializedValue);
    setError(getCompatibilityError(value, kind, allowedTypes));
  }

  useEffect(() => {
    onValidityChange(!error);
  }, [error, onValidityChange]);

  const updateDraft = (nextDraft: string) => {
    setDraft(nextDraft);
    if (kind === "string") {
      setError("");
      onChange(nextDraft);
      return;
    }

    if (kind === "number" || kind === "integer") {
      const parsed = Number(nextDraft);
      const isValid =
        nextDraft.trim() &&
        Number.isFinite(parsed) &&
        (kind !== "integer" || Number.isInteger(parsed));
      if (isValid) {
        setError("");
        onChange(parsed);
      } else {
        setError(
          kind === "integer"
            ? "Enter a whole number."
            : "Enter a valid number."
        );
      }
      return;
    }

    if (kind === "boolean") {
      if (nextDraft === "true" || nextDraft === "false") {
        setError("");
        onChange(nextDraft === "true");
      } else {
        setError("Enter true or false.");
      }
      return;
    }

    try {
      const parsed = JSON.parse(nextDraft) as NodeInputConstantValue;
      if (!isConstantValueCompatible(parsed, kind, allowedTypes)) {
        setError(`Enter JSON matching ${allowedTypes?.join(" | ")}.`);
        return;
      }
      if (
        kind === "object" &&
        (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      ) {
        setError("Enter a JSON object.");
        return;
      }
      setError("");
      onChange(parsed);
    } catch {
      setError("Enter valid JSON.");
    }
  };

  if (kind === "boolean" && isCompatible) {
    return (
      <div className="flex w-full items-center gap-1.5">
        <ConstantValueIcon />
        <select
          aria-label={`Constant value for ${inputKey}`}
          autoFocus={autoFocus}
          data-testid={testId}
          disabled={disabled}
          onFocus={autoFocus ? onAutoFocusComplete : undefined}
          value={value === true ? "true" : "false"}
          onChange={(event) => onChange(event.target.value === "true")}
          className="min-w-0 flex-1 rounded border border-slate-300 bg-white p-1.5 type-body outline-none focus:border-slate-500 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
        >
          <option value="false">false</option>
          <option value="true">true</option>
        </select>
      </div>
    );
  }

  const commonProps = {
    "aria-label": `Constant value for ${inputKey}`,
    "aria-invalid": error ? (true as const) : undefined,
    autoFocus,
    "data-testid": testId,
    disabled,
    onFocus: autoFocus ? onAutoFocusComplete : undefined,
    value: draft,
    onChange: (
      event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
    ) => updateDraft(event.target.value),
    className: `min-w-0 flex-1 rounded border bg-white p-1.5 type-body outline-none disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500 ${
      error
        ? "border-red-300 focus:border-red-500"
        : "border-slate-300 focus:border-slate-500"
    }`,
  };

  return (
    <div className="min-w-0 flex-1">
      <div className="flex w-full items-start gap-1.5">
        <ConstantValueIcon />
        {kind === "object" || kind === "json" ? (
          <textarea {...commonProps} rows={3} />
        ) : (
          <input
            {...commonProps}
            step={
              kind === "integer" ? 1 : kind === "number" ? "any" : undefined
            }
            type={
              (kind === "number" || kind === "integer") && isCompatible
                ? "number"
                : "text"
            }
          />
        )}
      </div>
      {error && (
        <p className="mt-1 type-ui text-xs text-red-600" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

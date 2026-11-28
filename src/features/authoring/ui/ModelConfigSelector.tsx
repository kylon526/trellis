"use client";

import { useId } from "react";
import {
  DEFAULT_REASONING_EFFORT,
  REASONING_EFFORT_OPTIONS,
  SKILL_MODEL_NAME,
  createDefaultModelConfig,
  isReasoningEffort,
} from "@/src/features/authoring/model-config";
import { getCompatibleReasoningEffort, getSupportedModel, SUPPORTED_MODELS } from "@/src/features/authoring/model-registry";
import type { ModelConfig } from "@/src/features/authoring/types";

type ModelConfigSelectorVariant = "workspace" | "compact" | "settings";

interface ModelConfigSelectorProps {
  value?: Partial<ModelConfig>;
  onChange: (value: ModelConfig) => void;
  disabled?: boolean;
  variant?: ModelConfigSelectorVariant;
  className?: string;
  modelLabel?: string;
  reasoningLabel?: string;
}

const VARIANT_STYLES: Record<
  ModelConfigSelectorVariant,
  {
    fieldClassName: string;
    labelClassName: string;
    controlClassName: string;
    disabledClassName: string;
    idleClassName: string;
    helperClassName: string;
  }
> = {
  workspace: {
    fieldClassName: "space-y-2",
    labelClassName: "app-label text-slate-400 ml-1",
    controlClassName:
      "w-full p-3 border rounded-2xl transition-all shadow-sm type-ui font-bold",
    disabledClassName:
      "bg-slate-50 text-slate-500 border-slate-200 cursor-not-allowed",
    idleClassName:
      "bg-white border-slate-200 text-slate-700 hover:border-slate-300 focus:border-slate-500 focus:ring-2 focus:ring-slate-200",
    helperClassName: "app-form-helper",
  },
  compact: {
    fieldClassName: "space-y-1.5",
    labelClassName: "type-ui font-semibold text-gray-600",
    controlClassName:
      "w-full p-1.5 type-body border rounded outline-none transition-all",
    disabledClassName:
      "bg-slate-100 cursor-not-allowed border-slate-200 text-slate-500",
    idleClassName:
      "border-slate-300 bg-white text-slate-900 focus:border-slate-500 focus:ring-2 focus:ring-slate-200",
    helperClassName: "app-form-helper",
  },
  // Compact settings-page fields, matching the Skill Configuration tab.
  settings: {
    fieldClassName: "min-w-0",
    labelClassName: "mb-[5px] block text-pane-meta font-semibold text-slate-700",
    controlClassName:
      "block h-[34px] w-full min-w-0 rounded-[7px] border px-2 text-pane-body transition-[border-color,box-shadow] focus:outline-none",
    disabledClassName:
      "cursor-not-allowed border-slate-200 bg-slate-50 text-slate-500",
    idleClassName:
      "border-slate-300 bg-white text-slate-900 hover:border-slate-400 focus:border-slate-500 focus:ring-3 focus:ring-slate-200",
    helperClassName: "mt-1.5 text-pane-meta leading-normal text-slate-500",
  },
};

export function ModelConfigSelector({
  value,
  onChange,
  disabled = false,
  variant = "workspace",
  className = "grid grid-cols-1 gap-3",
  modelLabel = "Model",
  reasoningLabel = "Reasoning level",
}: ModelConfigSelectorProps) {
  const styles = VARIANT_STYLES[variant];
  const modelFieldId = useId();
  const reasoningFieldId = useId();
  const model = getSupportedModel(value?.model_name || SKILL_MODEL_NAME);
  const reasoningEffort = getCompatibleReasoningEffort(model, isReasoningEffort(value?.reasoning_effort)
    ? value.reasoning_effort
    : DEFAULT_REASONING_EFFORT);

  return (
    <div className={className}>
      <div className={styles.fieldClassName}>
        <label htmlFor={modelFieldId} className={styles.labelClassName}>
          {modelLabel}
        </label>
        <select id={modelFieldId} value={model.id} disabled={disabled}
          onChange={event => {
            const next = getSupportedModel(event.target.value);
            onChange(createDefaultModelConfig({ ...value, model_name: next.id,
              reasoning_effort: next.reasoning.includes(reasoningEffort) ? reasoningEffort : DEFAULT_REASONING_EFFORT }));
          }}
          className={`${styles.controlClassName} ${disabled ? styles.disabledClassName : styles.idleClassName}`}>
          {SUPPORTED_MODELS.map(model => <option key={model.id} value={model.id}>{model.label}</option>)}
        </select>
        <p className={styles.helperClassName}>${model.pricePerMillion.input} input / ${model.pricePerMillion.output} output per million tokens (standard, short context).</p>
      </div>

      <div className={styles.fieldClassName}>
        <label htmlFor={reasoningFieldId} className={styles.labelClassName}>
          {reasoningLabel}
        </label>
        <select
          id={reasoningFieldId}
          value={reasoningEffort}
          disabled={disabled}
          onChange={(event) => {
            const nextReasoningEffort = event.target.value;
            if (!isReasoningEffort(nextReasoningEffort)) return;

            onChange(
              createDefaultModelConfig({
                ...value,
                reasoning_effort: nextReasoningEffort,
              })
            );
          }}
          className={`${styles.controlClassName} ${variant === "settings" ? "" : "pr-5 "}${
            disabled ? styles.disabledClassName : styles.idleClassName
          }`}
        >
          {REASONING_EFFORT_OPTIONS.filter(option => model.reasoning.includes(option.id)).map((option) => (
            <option key={option.id} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

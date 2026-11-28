"use client";

import { CONFIG_HELP_CLASS, configControlClass } from "@/src/features/resources/ui";
import type { SkillInputDraft, SkillInputField } from "../skill-input-form";

const LABEL_CLASS = "text-pane-meta font-semibold text-slate-700";
const TYPE_CHIP_CLASS = "rounded-[4px] bg-slate-100 px-1.5 py-px font-mono text-pane-caption font-medium text-slate-500";
const ERROR_CLASS = "mt-1.5 text-pane-meta leading-normal text-red-700";

/** One labeled editor per trigger field. Every field is required. */
export function SkillInputFields({ idPrefix, fields, draft, errors, disabled, onChange }: {
  idPrefix: string;
  fields: SkillInputField[];
  draft: SkillInputDraft;
  errors: Record<string, string>;
  disabled?: boolean;
  onChange: (name: string, value: string | boolean) => void;
}) {
  if (fields.length === 0) {
    return <p className={CONFIG_HELP_CLASS}>This Skill&rsquo;s trigger has no input fields.</p>;
  }

  return <>
    {fields.map((field, index) => {
      const id = `${idPrefix}-field-${index}`;
      const error = errors[field.name];
      const typeId = `${id}-type`;
      const helpId = `${id}-help`;
      const errorId = `${id}-error`;
      const describedBy = [typeId, field.kind === "json" ? helpId : "", error ? errorId : ""].filter(Boolean).join(" ");
      const typeChip = <span id={typeId} className={TYPE_CHIP_CLASS}>{field.typeLabel}</span>;
      const raw = draft[field.name];
      const text = typeof raw === "string" ? raw : "";

      if (field.kind === "boolean") {
        return <div key={field.name}>
          <div className="flex items-center gap-2">
            <input id={id} type="checkbox" className="h-4 w-4 accent-[var(--entity-600)]" checked={raw === true} disabled={disabled}
              aria-describedby={describedBy} onChange={event => onChange(field.name, event.target.checked)} />
            <label htmlFor={id} className={LABEL_CLASS}>{field.name}</label>
            {typeChip}
          </div>
          {error && <p id={errorId} className={ERROR_CLASS}>{error}</p>}
        </div>;
      }

      return <div key={field.name}>
        <div className="mb-[5px] flex items-center gap-1.5">
          <label htmlFor={id} className={LABEL_CLASS}>{field.name}</label>
          {typeChip}
        </div>
        {field.kind === "json"
          ? <textarea id={id} rows={3} className={`${configControlClass({ multiline: true, mono: true })} resize-y`} value={text} disabled={disabled}
              placeholder={field.example} aria-required="true" aria-invalid={error ? true : undefined} aria-describedby={describedBy}
              spellCheck={false} onChange={event => onChange(field.name, event.target.value)} />
          : <input id={id} type={field.kind === "string" ? "text" : "number"} step={field.kind === "integer" ? 1 : field.kind === "number" ? "any" : undefined}
              className={configControlClass()} value={text} disabled={disabled} aria-required="true" aria-invalid={error ? true : undefined}
              aria-describedby={describedBy} onChange={event => onChange(field.name, event.target.value)} />}
        {field.kind === "json" && <p id={helpId} className={CONFIG_HELP_CLASS}>Enter JSON, for example <code className="font-mono">{field.example}</code>.</p>}
        {error && <p id={errorId} className={ERROR_CLASS}>{error}</p>}
      </div>;
    })}
  </>;
}

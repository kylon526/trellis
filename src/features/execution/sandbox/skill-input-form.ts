import type { ManifestNode, StructuredSchemaDefinition } from "@/src/features/authoring";
import { validateSkillInput } from "../skills/runtime/trigger-input";

/** How a trigger field is edited: text, numeric, a checkbox, or JSON for objects and arrays. */
export type SkillInputFieldKind = "string" | "number" | "integer" | "boolean" | "json";

export type SkillInputField = {
  name: string;
  kind: SkillInputFieldKind;
  /** The declared type, as shown on the Trigger node. */
  typeLabel: string;
  /** Example JSON for `json` fields. */
  example?: string;
};

/** Raw editor values keyed by field name: text for most fields, a boolean for checkboxes. */
export type SkillInputDraft = Record<string, string | boolean>;

export type SkillInputBuildResult =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; errors: Record<string, string> };

const JSON_EXAMPLES: Record<string, string> = {
  object: '{"key": "value"}',
  "array<object>": '[{"key": "value"}]',
  "array<string>": '["first", "second"]',
  "array<number>": "[1, 2]",
  "array<integer>": "[1, 2]",
  "array<boolean>": "[true, false]",
};

function describeField(name: string, hint: unknown): SkillInputField {
  if (Array.isArray(hint)) return { name, kind: "json", typeLabel: "array<object>", example: JSON_EXAMPLES["array<object>"] };
  if (hint && typeof hint === "object") return { name, kind: "json", typeLabel: "object", example: JSON_EXAMPLES.object };

  // Fields are edited as required; a legacy `?` marker does not change the editor.
  const type = String(hint ?? "string").trim().replace(/\?$/, "").toLowerCase();
  if (type === "number" || type === "integer" || type === "boolean") return { name, kind: type, typeLabel: type };
  const itemType = type.match(/^array<(.+)>$/)?.[1] ?? type.match(/^(.+)\[\]$/)?.[1];
  if (itemType) {
    const typeLabel = `array<${itemType}>`;
    return { name, kind: "json", typeLabel, example: JSON_EXAMPLES[typeLabel] ?? "[]" };
  }
  if (type === "object" || type === "dict") return { name, kind: "json", typeLabel: "object", example: JSON_EXAMPLES.object };
  if (type === "array") return { name, kind: "json", typeLabel: "array", example: "[]" };
  if (type === "any" || type === "unknown") return { name, kind: "json", typeLabel: type, example: '"value"' };
  // Unrecognized hints are validated as strings at runtime.
  return { name, kind: "string", typeLabel: "string" };
}

export function getSkillInputFields(expectedPayload: StructuredSchemaDefinition | undefined): SkillInputField[] {
  return Object.entries(expectedPayload ?? {}).map(([name, hint]) => describeField(name, hint));
}

export function getTriggerPayload(nodes: ManifestNode[] | undefined): StructuredSchemaDefinition | undefined {
  const trigger = nodes?.find(node => node.type === "trigger");
  return trigger?.type === "trigger" ? trigger.data.expected_payload : undefined;
}

const topLevelField = (path: string) => path.split(/[.[]/, 1)[0];

/**
 * Converts editor values into the structured Skill input. Every field needs a value of
 * its declared type; the result is then checked with the same validator the runtime uses.
 */
export function buildSkillInput(
  expectedPayload: StructuredSchemaDefinition | undefined,
  draft: SkillInputDraft
): SkillInputBuildResult {
  const errors: Record<string, string> = {};
  const value: Record<string, unknown> = {};

  for (const field of getSkillInputFields(expectedPayload)) {
    const raw = draft[field.name];
    if (field.kind === "boolean") {
      value[field.name] = raw === true;
      continue;
    }
    const text = typeof raw === "string" ? raw : "";
    if (field.kind === "string") {
      if (!text) errors[field.name] = "Enter a value.";
      else value[field.name] = text;
      continue;
    }
    if (!text.trim()) {
      errors[field.name] = field.kind === "json" ? "Enter a JSON value." : "Enter a number.";
      continue;
    }
    if (field.kind === "json") {
      try {
        value[field.name] = JSON.parse(text);
      } catch {
        errors[field.name] = "Enter valid JSON.";
      }
      continue;
    }
    const number = Number(text.trim());
    if (!Number.isFinite(number)) errors[field.name] = "Enter a valid number.";
    else if (field.kind === "integer" && !Number.isInteger(number)) errors[field.name] = "Enter a whole number.";
    else value[field.name] = number;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const validation = validateSkillInput(expectedPayload, value);
  if (validation.ok) return { ok: true, value: validation.value };
  for (const issue of validation.issues) {
    const field = topLevelField(issue.field);
    errors[field] ??= `${issue.field} ${issue.message}.`;
  }
  return { ok: false, errors };
}

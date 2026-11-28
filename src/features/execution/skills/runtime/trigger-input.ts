import {
  isStructuredSchemaDefinition,
  splitNullableObjectSchema,
  type StructuredSchemaDefinition,
} from "@/src/features/authoring";
import { parseSchemaTypeHint as parseTypeHint } from "@/src/features/execution/shared/schema-mapper";

/** One field-level reason a Skill input was rejected. `field` is a dotted path such as `customer.tags[0]`. */
export type SkillInputIssue = { field: string; message: string };

export type SkillInputValidationResult =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; issues: SkillInputIssue[] };

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

type PrimitiveCheck = { label: string; accepts: (value: unknown) => boolean };

const PRIMITIVE_CHECKS: Record<string, PrimitiveCheck> = {
  string: { label: "a string", accepts: value => typeof value === "string" },
  number: { label: "a number", accepts: value => typeof value === "number" && Number.isFinite(value) },
  integer: { label: "an integer", accepts: value => typeof value === "number" && Number.isInteger(value) },
  boolean: { label: "a boolean", accepts: value => typeof value === "boolean" },
  object: { label: "an object", accepts: isPlainObject },
  dict: { label: "an object", accepts: isPlainObject },
  any: { label: "a value", accepts: value => value !== null && value !== undefined },
  unknown: { label: "a value", accepts: value => value !== null && value !== undefined },
  array: { label: "an array", accepts: Array.isArray },
};

// Unrecognized hints validate as strings, matching the schema mapper.
const primitiveCheck = (type: string) => PRIMITIVE_CHECKS[type] ?? PRIMITIVE_CHECKS.string;

const joinPath = (base: string, key: string) => (base ? `${base}.${key}` : key);

function validateValue(hint: unknown, value: unknown, path: string, issues: SkillInputIssue[]) {
  if (Array.isArray(hint)) {
    if (!Array.isArray(value)) {
      issues.push({ field: path, message: "must be an array of objects" });
      return;
    }
    const itemSchema = isStructuredSchemaDefinition(hint[0]) ? hint[0] : {};
    value.forEach((item, index) => validateObject(itemSchema, item, `${path}[${index}]`, issues));
    return;
  }

  if (isPlainObject(hint)) {
    const { schema, isNullable } = splitNullableObjectSchema(hint);
    if (value === null && isNullable) return;
    validateObject(schema, value, path, issues);
    return;
  }

  const { type, itemType } = parseTypeHint(String(hint ?? "string"));
  if (itemType) {
    if (!Array.isArray(value)) {
      issues.push({ field: path, message: `must be an array of ${itemType} values` });
      return;
    }
    const check = primitiveCheck(itemType);
    value.forEach((item, index) => {
      if (!check.accepts(item)) issues.push({ field: `${path}[${index}]`, message: `must be ${check.label}` });
    });
    return;
  }

  const check = primitiveCheck(type);
  if (!check.accepts(value)) issues.push({ field: path, message: `must be ${check.label}` });
}

function validateObject(
  schema: StructuredSchemaDefinition,
  value: unknown,
  path: string,
  issues: SkillInputIssue[]
) {
  if (!isPlainObject(value)) {
    issues.push({ field: path || "input", message: "must be an object" });
    return;
  }

  for (const key of Object.keys(value)) {
    if (!Object.hasOwn(schema, key)) {
      issues.push({ field: joinPath(path, key), message: "is not a field of this Skill's trigger" });
    }
  }

  for (const [key, hint] of Object.entries(schema)) {
    const fieldPath = joinPath(path, key);
    const fieldValue = value[key];
    // Legacy `type?` fields may be omitted or null. New trigger fields are always required.
    const optional = typeof hint === "string" && parseTypeHint(hint).optional;
    if (fieldValue === undefined || fieldValue === null) {
      if (optional) continue;
      if (fieldValue === undefined) {
        issues.push({ field: fieldPath, message: "is required" });
        continue;
      }
    }
    validateValue(hint, fieldValue, fieldPath, issues);
  }
}

/**
 * Deterministically checks a Skill's trigger input against its expected payload.
 * Required fields must be present with the declared type; unknown fields are rejected.
 * No model is consulted and no value is coerced.
 */
export function validateSkillInput(
  expectedPayload: StructuredSchemaDefinition | undefined,
  input: unknown
): SkillInputValidationResult {
  const issues: SkillInputIssue[] = [];
  validateObject(expectedPayload ?? {}, input, "", issues);
  return issues.length > 0
    ? { ok: false, issues }
    : { ok: true, value: input as Record<string, unknown> };
}

export function describeSkillInputIssues(issues: SkillInputIssue[]) {
  return `Invalid Skill input: ${issues.map(issue => `${issue.field} ${issue.message}`).join("; ")}.`;
}

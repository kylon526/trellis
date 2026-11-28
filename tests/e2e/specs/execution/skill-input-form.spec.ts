import { test, expect } from "@playwright/test";
import type { StructuredSchemaDefinition } from "@/src/features/authoring";
import { buildSkillInput, getSkillInputFields } from "@/src/features/execution/sandbox/skill-input-form";

const payload: StructuredSchemaDefinition = {
  name: "string",
  count: "number",
  active: "boolean",
  details: "object",
  tags: "array<string>",
  items: [{ sku: "string" }],
};

test("trigger fields map to editors by declared type", () => {
  expect(getSkillInputFields(payload).map(({ name, kind, typeLabel }) => ({ name, kind, typeLabel }))).toEqual([
    { name: "name", kind: "string", typeLabel: "string" },
    { name: "count", kind: "number", typeLabel: "number" },
    { name: "active", kind: "boolean", typeLabel: "boolean" },
    { name: "details", kind: "json", typeLabel: "object" },
    { name: "tags", kind: "json", typeLabel: "array<string>" },
    { name: "items", kind: "json", typeLabel: "array<object>" },
  ]);
  expect(getSkillInputFields({})).toEqual([]);
  expect(getSkillInputFields(undefined)).toEqual([]);
});

test("editor values become typed Skill input", () => {
  expect(buildSkillInput(payload, {
    name: "Avery", count: "0", active: true, details: '{"tier":"gold"}', tags: '["a","b"]', items: '[{"sku":"A-1"}]',
  })).toEqual({ ok: true, value: {
    name: "Avery", count: 0, active: true, details: { tier: "gold" }, tags: ["a", "b"], items: [{ sku: "A-1" }],
  } });
  // An untouched checkbox submits false rather than omitting the field.
  expect(buildSkillInput({ active: "boolean" }, {})).toEqual({ ok: true, value: { active: false } });
  expect(buildSkillInput({}, {})).toEqual({ ok: true, value: {} });
});

test("every field requires a value of its declared type", () => {
  expect(buildSkillInput(payload, { details: "{", tags: '["a", 1]', items: "[]", count: "" })).toEqual({ ok: false, errors: {
    name: "Enter a value.",
    count: "Enter a number.",
    details: "Enter valid JSON.",
  } });
  expect(buildSkillInput({ count: "integer" }, { count: "1.5" }))
    .toEqual({ ok: false, errors: { count: "Enter a whole number." } });
  expect(buildSkillInput({ tags: "array<string>", details: "object" }, { tags: '["a", 1]', details: "[]" })).toEqual({ ok: false, errors: {
    tags: "tags[1] must be a string.",
    details: "details must be an object.",
  } });
});

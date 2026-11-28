import { test, expect } from "@playwright/test";
import { z } from "zod";
import type { StructuredSchemaDefinition } from "@/src/features/authoring";
import { mapSchemaToZod } from "@/src/features/execution/shared/schema-mapper";
import {
  describeSkillInputIssues,
  validateSkillInput,
} from "@/src/features/execution/skills/runtime/trigger-input";

const payload: StructuredSchemaDefinition = {
  name: "string",
  count: "number",
  active: "boolean",
  details: "object",
  tags: "array<string>",
  scores: "array<number>",
  flags: "array<boolean>",
  records: "array<object>",
  items: [{ sku: "string", quantity: "number" }],
};

const valid = {
  name: "",
  count: 0,
  active: false,
  details: { anything: ["goes"] },
  tags: [],
  scores: [1.5, 0],
  flags: [true],
  records: [{ id: 1 }],
  items: [{ sku: "A-1", quantity: 2 }],
};

test("accepts typed input, including falsy values", () => {
  expect(validateSkillInput(payload, valid)).toEqual({ ok: true, value: valid });
  expect(validateSkillInput({}, {})).toEqual({ ok: true, value: {} });
  expect(validateSkillInput(undefined, {})).toEqual({ ok: true, value: {} });
});

test("reports every missing, mistyped, and unknown field by path", () => {
  const result = validateSkillInput(payload, {
    name: 42,
    active: "yes",
    details: [],
    tags: ["ok", 3],
    scores: "1",
    flags: [true],
    records: [{ id: 1 }, "two"],
    items: [{ sku: "A-1", quantity: "2", color: "red" }],
    extra: true,
  });

  expect(result.ok).toBe(false);
  if (result.ok) return;
  expect(result.issues).toEqual(expect.arrayContaining([
    { field: "extra", message: "is not a field of this Skill's trigger" },
    { field: "name", message: "must be a string" },
    { field: "count", message: "is required" },
    { field: "active", message: "must be a boolean" },
    { field: "details", message: "must be an object" },
    { field: "tags[1]", message: "must be a string" },
    { field: "scores", message: "must be an array of number values" },
    { field: "records[1]", message: "must be an object" },
    { field: "items[0].color", message: "is not a field of this Skill's trigger" },
    { field: "items[0].quantity", message: "must be a number" },
  ]));
  expect(result.issues).toHaveLength(10);
  expect(describeSkillInputIssues(result.issues.slice(0, 2)))
    .toBe("Invalid Skill input: extra is not a field of this Skill's trigger; name must be a string.");
});

test("rejects null for required fields and non-object input", () => {
  expect(validateSkillInput({ name: "string" }, { name: null }))
    .toEqual({ ok: false, issues: [{ field: "name", message: "must be a string" }] });
  for (const input of ["plain text", '{"name":"Avery"}', ["Avery"], null, 7]) {
    expect(validateSkillInput({ name: "string" }, input))
      .toEqual({ ok: false, issues: [{ field: "input", message: "must be an object" }] });
  }
});

test("lets legacy optional fields be omitted or null", () => {
  expect(validateSkillInput({ note: "string?" }, {}).ok).toBe(true);
  expect(validateSkillInput({ note: "string?" }, { note: null }).ok).toBe(true);
  expect(validateSkillInput({ note: "string?" }, { note: 1 }))
    .toEqual({ ok: false, issues: [{ field: "note", message: "must be a string" }] });
});

test("advertises to Agents the same field types the trigger accepts", () => {
  const schema: StructuredSchemaDefinition = {
    count: "integer",
    ratio: "number",
    ids: "array<integer>",
    scores: "array<number>",
    flags: "array<boolean>",
    records: "array<object>",
  };
  const agentSchema = mapSchemaToZod(schema);

  expect(z.toJSONSchema(agentSchema)).toMatchObject({
    properties: {
      count: { type: "integer" },
      ids: { type: "array", items: { type: "integer" } },
      scores: { type: "array", items: { type: "number" } },
      flags: { type: "array", items: { type: "boolean" } },
      records: { type: "array", items: { type: "object" } },
    },
  });

  const valid = { count: 3, ratio: 0.5, ids: [1, 2], scores: [1.5], flags: [false], records: [{ id: 1 }] };
  expect(agentSchema.safeParse(valid).success).toBe(true);
  expect(validateSkillInput(schema, valid).ok).toBe(true);

  for (const invalid of [
    { ...valid, count: "3" },
    { ...valid, count: 3.5 },
    { ...valid, ids: [1, "2"] },
    { ...valid, scores: ["1.5"] },
    { ...valid, flags: ["false"] },
    { ...valid, records: ["one"] },
  ]) {
    expect(agentSchema.safeParse(invalid).success).toBe(false);
    expect(validateSkillInput(schema, invalid).ok).toBe(false);
  }
});

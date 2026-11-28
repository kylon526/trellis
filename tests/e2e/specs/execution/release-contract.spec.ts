import { test, expect } from "@playwright/test";
import type { ManifestNode } from "@/src/features/authoring";
import { ReleaseError } from "@/src/features/authoring/releases";
import { assertReleasedSkillInput, parseReleaseRunRequest } from "@/src/features/execution/releases/request";
import { createFrozenModel } from "@/src/features/execution/shared/frozen-model";

test("released requests accept only runtime inputs and server-issued resume identities", () => {
  expect(parseReleaseRunRequest({ threadId: "thread", input: {} }, "skill").profile).toBe("default");
  for (const extra of [{ config: {} }, { manifest: {} }, { model: "different" }, { resume_value: "unbound" }]) {
    expect(() => parseReleaseRunRequest({ threadId: "thread", input: {}, ...extra }, "skill")).toThrow(/runtime inputs/);
  }
  expect(() => parseReleaseRunRequest({ threadId: "thread", resume: { data: "answer", state: {} } }, "skill")).toThrow(/runId/);
  expect(() => parseReleaseRunRequest({ threadId: "thread", input: {}, model_strategy: "fast" }, "skill")).toThrow(/captured Agent/);
  for (const profile of [["fast"], {}, null, 1]) {
    expect(() => parseReleaseRunRequest({ threadId: "thread", input: "hello", model_strategy: profile }, "agent")).toThrow(/captured Agent/);
  }
});

test("Skill runs require an input object and Agent runs require text", () => {
  expect(parseReleaseRunRequest({ threadId: "thread", input: { name: "Avery" } }, "skill").input).toEqual({ name: "Avery" });
  for (const input of ["", '{"name":"Avery"}', "Avery", ["Avery"], null, 7, undefined]) {
    expect(() => parseReleaseRunRequest({ threadId: "thread", input }, "skill")).toThrow(/JSON object/);
  }
  expect(parseReleaseRunRequest({ threadId: "thread", input: "hello" }, "agent").input).toBe("hello");
  for (const input of ["", "  ", { text: "hello" }, undefined]) {
    expect(() => parseReleaseRunRequest({ threadId: "thread", input }, "agent")).toThrow(/input text/);
  }
});

test("released Skill input is validated against the captured trigger before a run starts", () => {
  const manifest = { graph_topology: { nodes: [{ id: "trigger", type: "trigger", position: { x: 0, y: 0 },
    data: { label: "Trigger", expected_payload: { name: "string", count: "number" } } }] as ManifestNode[] } };
  expect(() => assertReleasedSkillInput(manifest, { input: { name: "Avery", count: 0 } })).not.toThrow();
  let failure: unknown;
  try { assertReleasedSkillInput(manifest, { input: { name: 1, extra: true } }); } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(ReleaseError);
  expect(failure).toMatchObject({ code: "INVALID_INPUT", status: 400, details: { issues: [
    { field: "extra", message: "is not a field of this Skill's trigger" },
    { field: "name", message: "must be a string" },
    { field: "count", message: "is required" },
  ] } });
  const resume = { runId: "77777777-7777-4777-8777-777777777777", interruptId: "88888888-8888-4888-8888-888888888888", data: "ok" };
  expect(() => assertReleasedSkillInput(manifest, { input: {}, resume })).not.toThrow();
});

test("frozen model adapters retain model IDs even when no longer in the authoring registry", () => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-only-no-network";
  try {
    const model = createFrozenModel({ provider: "openai", modelName: "archived-model-id", useResponsesApi: true, reasoning: { effort: "low" }, maxTokens: 1234 });
    expect(model.model).toBe("archived-model-id");
    expect(model.maxTokens).toBe(1234);
    const retired = createFrozenModel({ provider: "openai", modelName: "gpt-5.6-sol", useResponsesApi: true, reasoning: { effort: "none" }, maxTokens: 1234 });
    expect(retired.model).toBe("gpt-6.1-sol");
    expect(retired.reasoning).toEqual({ effort: "low" });
    expect(retired.maxTokens).toBe(1234);
  } finally {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
  }
});

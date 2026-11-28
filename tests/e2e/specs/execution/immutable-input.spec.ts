import { test, expect } from "@playwright/test";
import type { TriggerManifestNode } from "@/src/features/authoring";
import {
  IMMUTABLE_INPUT_STATE_KEY,
  ImmutableInputViolationError,
  assertImmutableInputIntegrity,
  assertNoImmutableInputWrites,
  createImmutableInputState,
  omitImmutableInputEnvelope,
} from "@/src/features/execution/skills/runtime/immutable-input";

function buildTrigger(): TriggerManifestNode {
  return {
    id: "trigger",
    type: "trigger",
    position: { x: 0, y: 0 },
    data: {
      label: "Trigger",
      expected_payload: {
        customer: "object",
        request: "string",
      },
      initialization_mapping: {},
    },
  };
}

test("immutable input guards reject overwrite, deletion, and nested mutation", () => {
  const trigger = buildTrigger();
  const state = createImmutableInputState(
    '{"customer":{"id":"CASE-0042","tags":["priority"]},"request":"Review"}',
    {
      customer: { id: "CASE-0042", tags: ["priority"] },
      request: "Review",
    },
    trigger
  );

  expect(() =>
    assertNoImmutableInputWrites(
      state,
      { request: "Rewritten" },
      "Rewrite step"
    )
  ).toThrow(ImmutableInputViolationError);

  expect(() =>
    assertNoImmutableInputWrites(
      state,
      { summary: "New derived data" },
      "Summary step"
    )
  ).not.toThrow();

  const changedState = structuredClone(state);
  (changedState.customer as { id: string }).id = "CASE-9999";
  expect(() =>
    assertImmutableInputIntegrity(changedState, "Mutation step")
  ).toThrow(/customer\.id/);

  const appendedState = structuredClone(state);
  (
    appendedState.customer as { tags: string[] }
  ).tags.push("new-derived-tag");
  expect(() =>
    assertImmutableInputIntegrity(appendedState, "Append step")
  ).toThrow(/customer\.tags\[1\]/);

  const deletedState = structuredClone(state);
  delete deletedState.request;
  expect(() =>
    assertImmutableInputIntegrity(deletedState, "Deletion step")
  ).toThrow(/request/);

  expect(omitImmutableInputEnvelope(state)).not.toHaveProperty(
    IMMUTABLE_INPUT_STATE_KEY
  );
});

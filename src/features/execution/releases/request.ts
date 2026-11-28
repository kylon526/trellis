import type { ManifestNode, TriggerManifestNode } from "@/src/features/authoring";
import { ReleaseError, assertReleaseUuid } from "@/src/features/authoring/releases";
import { describeSkillInputIssues, validateSkillInput } from "../skills/runtime/trigger-input";

export type SkillRunInput = Record<string, unknown>;

const isPlainObject = (value: unknown): value is SkillRunInput =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function parseReleaseRunRequest(value: unknown, kind: "skill" | "agent") {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ReleaseError("INVALID_REQUEST", 400, "Supply a JSON request.");
  const body = value as Record<string, unknown>;
  if (Object.keys(body).some(key => !["input", "threadId", "model_strategy", "mcpHeaders", "resume"].includes(key))
    || typeof body.threadId !== "string" || !body.threadId.trim() || body.threadId.length > 200) {
    throw new ReleaseError("INVALID_REQUEST", 400, "Supply a threadId and only runtime inputs; released configuration cannot be overridden.");
  }
  const profile = body.model_strategy === undefined ? "default" : body.model_strategy;
  if (typeof profile !== "string" || !["default", "fast", "reasoning"].includes(profile) || (kind === "skill" && profile !== "default")) {
    throw new ReleaseError("INVALID_REQUEST", 400, "Choose a captured Agent model profile.");
  }
  let resume: { runId: string; interruptId: string; data: unknown } | undefined;
  if (body.resume !== undefined) {
    const submitted = body.resume;
    if (!submitted || typeof submitted !== "object" || Array.isArray(submitted)
      || !("runId" in submitted) || typeof submitted.runId !== "string"
      || !("interruptId" in submitted) || typeof submitted.interruptId !== "string"
      || !("data" in submitted) || Object.keys(submitted).some(key => !["runId", "interruptId", "data"].includes(key))
      || body.input !== undefined) throw new ReleaseError("INVALID_REQUEST", 400, "Resume requires runId, interruptId, and data, without new input or state.");
    assertReleaseUuid(submitted.runId); assertReleaseUuid(submitted.interruptId);
    resume = { runId: submitted.runId, interruptId: submitted.interruptId, data: submitted.data };
  } else if (kind === "skill" && !isPlainObject(body.input)) {
    // Skill input is structured; JSON-encoded strings are not decoded.
    throw new ReleaseError("INVALID_REQUEST", 400, "Supply Skill input as a JSON object whose fields match the Skill's trigger.");
  } else if (kind === "agent" && (typeof body.input !== "string" || !body.input.trim())) {
    throw new ReleaseError("INVALID_REQUEST", 400, "Supply input text.");
  }
  const input: string | SkillRunInput = kind === "skill"
    ? isPlainObject(body.input) ? body.input : {}
    : typeof body.input === "string" ? body.input : "";
  return { input, threadId: body.threadId.trim(),
    profile: profile as "default" | "fast" | "reasoning", resume, mcpHeaders: body.mcpHeaders };
}

/** Rejects a new Skill run whose input does not match the released trigger, before any run is claimed. */
export function assertReleasedSkillInput(manifest: { graph_topology: { nodes: ManifestNode[] } },
  body: { input: unknown; resume?: unknown }) {
  if (body.resume) return;
  const trigger = manifest.graph_topology.nodes.find((node): node is TriggerManifestNode => node.type === "trigger");
  const validation = validateSkillInput(trigger?.data.expected_payload, body.input);
  if (!validation.ok) {
    throw new ReleaseError("INVALID_INPUT", 400, describeSkillInputIssues(validation.issues), { issues: validation.issues });
  }
}

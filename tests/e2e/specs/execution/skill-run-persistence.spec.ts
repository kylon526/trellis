import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { DEFAULT_SKILL_CONFIG, type SkillConfig } from "@/src/features/authoring";
import { dataPinId } from "@/src/features/authoring/canvas/data-connections";
import { executeAgentManifest, generateManifest } from "@/src/features/execution/skills";
import { getRuntimeDatabasePool } from "@/src/infrastructure/persistence/checkpointer";
import { connectResourceReferenceDatabase } from "../../support/resourceReferenceDatabase";

// Runs against the local Supabase database in GitHub Actions; no browser or model is used.

function approvalManifest() {
  const config: SkillConfig = { ...DEFAULT_SKILL_CONFIG, id: "persistence-skill", name: "Persistence skill", orchestration: {
    nodes: [
      { id: "trigger", type: "trigger", position: { x: 0, y: 0 },
        data: { label: "Trigger", expected_payload: { request: "string" }, initialization_mapping: { request: "request" } } },
      { id: "approval", type: "interrupt", position: { x: 300, y: 0 }, data: {
        label: "Approval", output_mapping: { human_input: "approval" },
        inputs: [{ id: "request", name: "request", type: "string" }],
        prompt: [{ type: "text", value: "Approve " }, { type: "input", inputId: "request" }, { type: "text", value: "?" }],
      } },
      { id: "response", type: "response", position: { x: 600, y: 0 }, data: { label: "Response",
        inputs: [{ id: "request", name: "request", type: "string" }, { id: "answer", name: "answer", type: "string" }] } },
    ],
    edges: [{ id: "start", source: "trigger", target: "approval" }, { id: "finish", source: "approval", target: "response" }],
    viewport: { x: 0, y: 0, zoom: 1 },
    editor: { dataConnections: [
      { id: "request-approval", source: "trigger", sourceHandle: dataPinId("initialization_mapping", "request"),
        target: "approval", targetHandle: dataPinId("input_mapping", "request") },
      { id: "request-response", source: "trigger", sourceHandle: dataPinId("initialization_mapping", "request"),
        target: "response", targetHandle: dataPinId("input_mapping", "request") },
      { id: "answer-response", source: "approval", sourceHandle: dataPinId("output_mapping", "human_input"),
        target: "response", targetHandle: dataPinId("input_mapping", "answer") },
    ] },
  } };
  return generateManifest(config, []);
}

// Closing the pool drops every connection this process holds; the next call opens new ones.
async function simulateRestart() {
  await getRuntimeDatabasePool().end();
  (globalThis as { pool?: unknown }).pool = undefined;
}

test("paused Skill runs are saved in the database and resume after a restart", async () => {
  const database = await connectResourceReferenceDatabase();
  const threadId = `skill-persistence-${randomUUID()}`;
  const readCheckpoint = async () => (await database.query(
    "SELECT next_node_id, state FROM public.skill_run_checkpoints WHERE thread_id = $1", [threadId])).rows[0];
  try {
    const manifest = approvalManifest();
    const paused = await executeAgentManifest(manifest, { request: "Publish" }, threadId);
    expect(paused).toMatchObject({ status: "interrupted", node: "approval", nodeLabel: "Approval", feedbackRequest: "Approve Publish?" });
    const saved = await readCheckpoint();
    expect(saved.next_node_id).toBe("approval");
    expect(saved.state.__final_payload__).toBeNull();

    await simulateRestart();
    const resumed = await executeAgentManifest(manifest, {}, threadId, "Approved");
    expect(resumed).toEqual({ status: "completed", result: { request: "Publish", answer: "Approved" } });
    expect(await readCheckpoint()).toBeUndefined();
    await expect(executeAgentManifest(manifest, {}, threadId, "Again")).rejects.toThrow("no active interrupt node");

    // A new run on the thread starts fresh and replaces any earlier paused state.
    await database.query(`INSERT INTO public.skill_run_checkpoints (thread_id, next_node_id, state)
      VALUES ($1, 'approval', '{"stale": true}')`, [threadId]);
    await executeAgentManifest(manifest, { request: "Archive" }, threadId);
    const replaced = await readCheckpoint();
    expect(replaced.state).not.toHaveProperty("stale");
    expect((await executeAgentManifest(manifest, {}, threadId, "Yes")).result).toEqual({ request: "Archive", answer: "Yes" });

    const grants = await database.query(`SELECT has_table_privilege('authenticated', 'public.skill_run_checkpoints', 'SELECT') AS author,
      has_table_privilege('anon', 'public.skill_run_checkpoints', 'SELECT') AS anonymous`);
    expect(grants.rows[0]).toEqual({ author: false, anonymous: false });
  } finally {
    await database.query("DELETE FROM public.skill_run_checkpoints WHERE thread_id = $1", [threadId]);
    await database.end();
    await getRuntimeDatabasePool().end().catch(() => undefined);
    (globalThis as { pool?: unknown }).pool = undefined;
  }
});

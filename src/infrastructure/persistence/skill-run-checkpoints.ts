import { getRuntimeDatabasePool } from "./checkpointer";

/** A paused Skill run: its full state and the Interrupt node it will resume at. */
export type SkillRunCheckpoint = {
  nextNodeId: string;
  state: Record<string, unknown>;
};

// One row per thread. Rows exist only while a run is paused at an Interrupt;
// completing, failing, or starting a new run on the thread removes it.
export async function saveSkillRunCheckpoint(threadId: string, checkpoint: SkillRunCheckpoint) {
  await getRuntimeDatabasePool().query(
    `INSERT INTO public.skill_run_checkpoints (thread_id, next_node_id, state)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (thread_id) DO UPDATE
       SET next_node_id = EXCLUDED.next_node_id, state = EXCLUDED.state, updated_at = now()`,
    [threadId, checkpoint.nextNodeId, JSON.stringify(checkpoint.state)]
  );
}

export async function loadSkillRunCheckpoint(threadId: string): Promise<SkillRunCheckpoint | null> {
  const result = await getRuntimeDatabasePool().query<{ next_node_id: string; state: Record<string, unknown> }>(
    "SELECT next_node_id, state FROM public.skill_run_checkpoints WHERE thread_id = $1",
    [threadId]
  );
  const row = result.rows[0];
  return row ? { nextNodeId: row.next_node_id, state: row.state } : null;
}

export async function deleteSkillRunCheckpoint(threadId: string) {
  await getRuntimeDatabasePool().query("DELETE FROM public.skill_run_checkpoints WHERE thread_id = $1", [threadId]);
}

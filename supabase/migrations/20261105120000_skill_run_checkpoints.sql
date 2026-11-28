-- Paused Skill runs for the in-house Skill executor, which replaces LangGraph
-- for Skills. One row per run thread exists only while that run waits at an
-- Interrupt: it holds the run state and the Interrupt node to resume at.
-- Completing, failing, or starting a new run on the thread deletes the row.
--
-- Like the LangGraph checkpoint tables that Agents still use, this table is
-- read and written only by the server over the runtime database connection,
-- never through PostgREST, so client roles have no grants.
CREATE TABLE public.skill_run_checkpoints (
  thread_id text PRIMARY KEY CHECK (length(thread_id) BETWEEN 1 AND 512),
  next_node_id text NOT NULL CHECK (length(next_node_id) BETWEEN 1 AND 512),
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.skill_run_checkpoints OWNER TO postgres;

REVOKE ALL ON TABLE public.skill_run_checkpoints FROM PUBLIC;
REVOKE ALL ON TABLE public.skill_run_checkpoints FROM anon;
REVOKE ALL ON TABLE public.skill_run_checkpoints FROM authenticated;
GRANT ALL ON TABLE public.skill_run_checkpoints TO service_role;

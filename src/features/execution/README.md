# Execution Feature

Owns skill compilation, skill runtime, reasoning runtime, sandbox execution, and trace event contracts.

This feature is responsible for how systems run, not how they are authored.

## Execution context contract

- Agent execution defaults to the `reasoning` model strategy.
  API callers may set `model_strategy` to `reasoning` or `fast`.
- Skill trigger input is structured. It must be an object whose fields match
  the trigger's expected payload: every field is required and typed (legacy
  `type?` fields may be omitted or null), and unknown fields are rejected.
  Validation is deterministic; no model extracts fields from free text or
  repairs invalid input.
- Path Selectors route with TypeSafe Jev (`jev-1.13.0`, `TYPESAFE_API_KEY`),
  not the Skill's generative model, including in existing releases. Each
  conditional route is one Noul question in a single request; the first route
  in order with P(true) > 0.5 wins, otherwise Otherwise. Requests have a
  10-second budget and at most one retry for HTTP 429/5xx. Any Jev failure fails
  the run; there is no fallback model or route. Provider error bodies are never
  logged. Cost events estimate input tokens at $0.042 per million.
- Response nodes return exactly their connected values and never call a model,
  including in existing releases whose Responses saved formatting
  instructions. PDF exports of structured data use a fixed Markdown template
  (`utils/data-markdown.ts`); text content renders as Markdown.
- Interrupt prompts are rendered from the node's author-written template and
  connected inputs (`renderInterruptPrompt`); no model writes them. Older
  Interrupts show their saved Feedback Request text verbatim.
- Tool steps call the OpenAI Responses API directly
  (`shared/openai-responses.ts`), not through LangChain. Output must match the
  Tool's output schema: it is requested as JSON-schema structured output
  (strict when the schema is fully closed; free-form `object`/`any` fields are
  sent non-strict) and always validated locally. Transient HTTP errors and
  invalid output are retried, for at most 3 attempts in total; HTTP 4xx errors,
  refusals, and token-limit stops are not retried. Each Tool run is a child
  execution scope, and every completed response's usage is recorded on it as
  a cost event. `OPENAI_BASE_URL`, `OPENAI_ORG_ID`, and `OPENAI_PROJECT_ID`
  are honored as the OpenAI SDK does.
- Skills run on an in-house executor (`skills/runtime/graph-runner.ts`), not
  LangGraph. It runs one node at a time from the trigger, applies each node's
  updates (every declared state key starts as null; updates to undeclared keys
  are ignored; the trigger's input envelope is written once), then routes.
  Once a step records `__error__`, routing ends the run, which completes with
  that error as its result. A run executes at most 25 nodes per start or
  resume. It pauses before an Interrupt and saves its state and the Interrupt
  to `skill_run_checkpoints`, so resuming does not depend on the process that
  paused it. A new run on a thread discards any earlier paused state. Skills
  without an Interrupt never read or write that table.
  Agents still use LangGraph and its checkpoint tables.
- The Skills runtime (`skills/**`) never imports LangChain or LangGraph:
  ESLint's `no-restricted-imports` rejects `@langchain/*`, `langchain`, and
  `langchain/*` there, including type-only imports. Agents still use
  LangChain, so the packages stay installed, and some shared modules the Skills
  runtime imports (`shared/frozen-model.ts`,
  `infrastructure/persistence/execution-lineage.ts`, and `checkpointer.ts`)
  still import LangChain for Agents. The rule covers direct imports only.
- Run endpoints deliver the outcome before bookkeeping. Writes a client's next
  request depends on, such as recording a pending interrupt, finish first;
  activity logs and lineage finalization run after the result is sent
  (`deliverThenSettle` for streams, `after()` via `runAfterResponse` for JSON)
  and still finish before the response ends. Independent setup reads and
  writes run in parallel.
- Skill trigger input is immutable for the lifetime of its checkpoint. Nodes
  may read input fields but must write transformations or generated values to
  separate state fields.
- Manifest compilation rejects output mappings that target an input field, and
  runtime guards enforce the same rule for restored checkpoints and dynamic
  writes.
- Data wires compile to opaque `__pin__:*` runtime channels. These channels are
  execution plumbing rather than user-authored memory variables: they remain
  available to the graph and its checkpoint, but their raw keys are omitted
  from reporter payloads and schema-less response output. Reports, responses,
  routing, and interrupt prompts see author-readable node-and-pin labels.

Session-only working/editor tests compile current Skill graphs with node-owned Tool definitions and current project MCP Servers. Exact resource-release tests and App execution use frozen snapshots and pinned dependencies. Old direct invocation endpoints return HTTP 410. Missing attached Skills and executable dependency references fail explicitly. The supported runtime endpoints are described in [Direct APIs](../../../docs/runtime/direct-apis.md).

# Direct runtime APIs

## Exact resource release testing (JES-1158)

Owning author sessions can invoke
`POST /api/projects/{projectId}/skills/{skillId}/releases/{releaseId}/run`
or the corresponding `agents/{agentId}` route. These endpoints require a trusted
origin and do not accept the global run token. They stream Playground events,
ending in `final`, `interrupt` (Skill), or `skill_interrupt` (Agent). Every terminal
event identifies `runId` and the exact selected target/version/model profile.

Send `{ "threadId": "conversation-id", "input": ..., "mcpHeaders": {} }`.

Skill `input` is a JSON object whose fields match the released trigger, for
example `{ "customer_name": "Avery", "order_count": 3 }`. A trigger with no
fields takes `{}`. Every field is required and must have its declared type;
unknown fields are rejected. A JSON-encoded string such as
`"{\"customer_name\":\"Avery\"}"` is not decoded and is rejected, as is free
text: no model extracts fields from input. A request without an object returns
HTTP 400 `INVALID_REQUEST`. An object that does not match the trigger returns
HTTP 400 `INVALID_INPUT` before any run starts; `error.issues` lists each
failing `field` path (such as `items[0].quantity`) with a `message`. Agent
`input` remains non-empty text.

Agent requests can select a captured `model_strategy`: `default`, `reasoning`, or
`fast`. Model IDs, adapter options, prompts, tools, schemas, and dependencies come
from immutable records; there is no recompilation from drafts or registry defaults.
MCP headers are keyed by connection UUID; only declared runtime headers are allowed.
When pinned Skills capture different definitions of the same connection, supply
the combined runtime headers required by all snapshots. Each Skill still applies
its own captured fixed and credential header definitions at dispatch.
Required headers must be supplied again on resume. Shared credentials resolve at
each dispatch and are never copied into snapshots or conversation metadata.

Reuse the thread to continue the selected target. Switching release or profile
with the same thread returns 409 `RUNTIME_TARGET_MISMATCH`. Interrupt events carry
a server-issued `interruptId`; resume with `{ "threadId": "conversation-id",
"resume": { "runId": "...", "interruptId": "...", "data": "answer" } }`.
Do not submit graph state or an interrupt object. Server-only context records
authorize and consume the pending interrupt, reject replay/overlapping execution,
and select the original checkpoint. A process crash leaves the conversation
unavailable for another dispatch; start a new conversation instead of replaying
potential side effects. Unsupported stored contracts fail explicitly.

## App invocation

External callers use `POST /api/apps/{appId}/preview/{entryPointId}/run` or
`POST /api/apps/{appId}/releases/{version}/{entryPointId}/run`, where `{version}`
is the release version such as `v2` (the App release ID is also accepted). Send an App
bearer credential or use the owning author session with a trusted origin. Keys
bind to one App preview or production release; production keys grant only an
explicit subset of that manifest's entry points. Invalid explicit bearer
credentials never fall back to cookies. Keys do not authorize authoring.

Requests use the same thread/input/model-profile/header/resume fields documented
above. Omit new input when resuming. Project, resource release, and manifest are
server-derived; callers cannot override them. Skills return completed/interrupted
JSON and Agents stream message, skill_interrupt, done, and error events. Terminal
responses identify runId and the selected App target; interruptions add a
server-issued interruptId. File export URLs remain scoped to private storage.

New preview conversations follow the saved working composition. Reusing a thread
after a composition change returns HTTP 409 PREVIEW_COMPOSITION_CHANGED. Production
threads stay pinned to their App release, including every child Skill invocation.
Shared connection credential changes affect subsequent dispatches without changing
release hashes or resetting conversations. Key rotation preserves principal and
grants while invalidating the old token. Revocation blocks subsequent requests,
including resume. Runs are limited to 20 per minute per principal with Retry-After.

See [Apps and publication](../release/apps.md) for authoring, publication, key
administration, and examples. Database and browser validation run in CI.

## Retired invocation paths

`POST /api/agents/{id}/run` and `POST /api/skills/{id}/run` return HTTP 410
INVOCATION_API_RETIRED for all callers. The global run token is no longer an
authorization path or required environment setting. Working/editor-draft tests
remain session-only through Playground and the simulation APIs. No external
consumer compatibility period is needed.

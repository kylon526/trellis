# Resource release foundations

Skill and Agent release creation implement the
[JES-1152 contract](https://linear.app/jessamine-labs/document/jes-1152-release-data-model-and-execution-contract-159017b9009c).
The Skill editor provides Graph, Configuration, and Releases tabs; the Agent
editor provides Configuration and Releases tabs. Both Releases tabs list the
working copy and releases, and inspect metadata and notes; Skills add the frozen
model and read-only graph, and Agents add the behavior prompt, model profiles, and
pinned Skill releases. The header **Create release** opens a form that creates a
version from the saved working revision; unsaved working changes must be saved
first and switching views preserves the draft. Selecting a release in Releases or
in the header version switcher makes it page-wide context, so the other tabs show
that frozen release read-only until **Back to working copy**. Inspection uses captured MCP schemas and does
not discover current tools or save authoring changes. Exact-release invocation is
documented in `docs/runtime/direct-apis.md`.

An owning author session can use:

- `POST /api/projects/{projectId}/skills/{skillId}/releases`
- `GET /api/projects/{projectId}/skills/{skillId}/releases`
- `GET /api/projects/{projectId}/skills/{skillId}/releases/{releaseId}`
- `POST /api/projects/{projectId}/agents/{agentId}/releases`
- `GET /api/projects/{projectId}/agents/{agentId}/releases`
- `GET /api/projects/{projectId}/agents/{agentId}/releases/{releaseId}`

Create from saved state using `{ "expectedRevision": 1, "changelog": "Summary",
"releaseNotes": "Developer notes" }`. The Skill GET API returns `draft_revision`.
Only these creation fields are accepted; callers cannot submit an executable
manifest or dependency list. The result is HTTP 201 with `{ "release": ... }`.
Updating frozen configuration or metadata is unsupported. List results include
metadata only; detail includes the read-only source graph and executable snapshot.

The server validates the active graph, resolves inline Tools and effective model
options, discovers each active MCP action's schemas, and derives its complete
connection reference set. Schema discovery uses the connection's shared
credentials. Required runtime headers remain declared caller inputs rather than
being persisted as values. Missing actions, unsupported schema references, or
unavailable required discovery prevent creation with an actionable error. The
current compiler contract supports object action schemas without `$ref` or
`$dynamicRef`; tool output schemas are optional when absent upstream.

Snapshots retain the complete saved source graph for inspection, including layout
and disconnected nodes. Execution captures only the compiler-active graph and
its dependencies. They include saved prompts and engine templates, effective
Skill/Tool model settings and actual provider options, input/output definitions,
mappings, persistence settings, interrupts, custom types, and fixed connection
definitions. Credentials, generations, and operational status are excluded.

Preparation runs outside the database transaction. A server-only publication
function rechecks Project ownership, locks the parent, checks `expectedRevision`,
allocates its next version, and inserts the snapshot and connection references in
one transaction. Stale revisions return HTTP 409 `SOURCE_REVISION_CHANGED`.
Concurrent creation from the same saved revision gets distinct increasing versions;
failed creation cannot leave a partial release or advance the allocator. Saving
authoring changes increments `draft_revision`; changing an authoring compilation
cache or allocating a release does not.

The SHA-256 content hash covers canonical `{source_json, execution_manifest_json}`:
object keys are sorted and array order is retained. Optional compiler fields are
first normalized to JSON; canonicalization rejects non-finite/non-JSON values.
Release identity/version, release notes, creation metadata, and operational state do not
enter this configuration hash. Releasing unchanged configuration may produce the
same hash at a new version. Database triggers reject snapshot/reference updates.

Authenticated owners have scoped read access to release records, without direct
insert/update/delete grants or permission to call the server publication function.
Composite Project foreign keys prevent references across Projects. Retained
releases protect the working Skill and every executable connection from deletion;
the APIs return HTTP 409 for such deletion attempts. No hosted schema or data
conversion is performed by implementation. Apply the appended migrations only
through the separately authorized deployment process.

GitHub Actions owns migration execution, publication concurrency, access/scoping,
deletion protection, and the release test suite. Local checks are lint and
TypeScript. The SDK/model tests use an in-memory transport; snapshot preparation
tests inject MCP discovery and make no provider calls.

## Explicit Agent dependencies

Save Agent working selections through its existing authoring API using
`skill_releases: [{ skill_id, skill_release_id }]`. The Agent editor exposes a
release selector for each attached Skill and does not preselect a newest version.
Every binding must identify that Skill's release in the same Project. Ordinary
working saves may leave a Skill unpinned; Agent publication requires exactly one
explicit release for every selected Skill. Removing a Skill removes its working
pin. Omitting pin updates preserves existing selections; `[]` clears them.

Working JSON and `agent_working_skill_bindings` update transactionally. Database
constraints protect chosen releases and validate the logical Skill as well as the
Project. Agent snapshots capture ordered Skill release bindings, the complete
transitive connection ID set, frozen Skill tool declarations, effective model
profiles (`default`, `reasoning`, `fast`), and generated routing/final-response
prompt configuration. Default and reasoning profiles use the saved effort; fast
uses the selected model with no reasoning. Released Skill descriptions and trigger
schemas supply the inventory, rather than current working Skill descriptions.

The Agent creation API accepts the same revision/changelog/release-notes request
as Skill creation. A new working pin or model selection requires a new Agent
release to affect released configuration. Existing Agent snapshots and retained
Skill references remain unchanged. The server-only transaction checks ownership
and source revision again, allocates a version, and commits all binding rows with
the snapshot. No latest pointer is resolved and no Skill release is made implicitly.

`POST .../skills/{skillId}/release-notes` and `POST .../agents/{agentId}/release-notes`
take `{expectedRevision}` and return a drafted `{changelog, releaseNotes}` for the
next release; they publish nothing. They reject a stale revision (409) and compare
the saved working copy with the latest release: changed settings with clipped
before/after values, and for Skills the added, removed, and edited graph nodes,
control flow, and data wires (node positions and the viewport are ignored). Agent
drafts also supply the changelog summary and release notes of each newly adopted
Skill release. All of it reaches the fast model as untrusted context. A working
copy without functional changes returns a fixed republish summary without calling
a model. Release composers for Apps, Skills, and Agents request a draft when they
open, reuse it in the same browser until the saved revision or latest release
changes, and never replace fields the author has typed in.

Release creation does not change current working-state Playground execution.
Playground's version selector explicitly targets saved working state, an editor
draft, or a specific release. Release inspection links to that exact version.
Changing versions resets the conversation and pending interrupts; changing an
Agent's captured model profile also resets the thread. Released Agent MCP header
inputs come from its pinned Skill snapshots, never live working definitions.
Project/Organization deletion checks retained releases and
deletes descendants in a single database transaction under owner RLS. Foreign
keys remain authoritative if deletion races with publication; a conflict rolls
back the entire hierarchy deletion and returns HTTP 409.

# Apps and production delivery

Apps belong to one Project. Their working composition selects explicit Skill or
Agent release IDs with unique URL-safe aliases (`[a-z][a-z0-9-]{0,62}`). Every
entry point is callable; production key grants decide which entry points a caller
may use. Selecting an Agent retains its transitive Skill and connection
references. Saving never follows the latest resource draft or release.

The App editor does not expose the alias. It names each entry point after the
selected resource when the entry point is added (suffixed to stay unique) and
keeps that alias when only the version changes. The API accepts explicit aliases.

Owner-session authoring endpoints:

- `GET/POST /api/projects/{projectId}/apps`
- `GET/PATCH /api/projects/{projectId}/apps/{appId}`
- `GET /api/projects/{projectId}/apps/resources`

Creation takes `{name, description}` and atomically provisions an empty App and
its preview credential. The response reveals that credential once; the database
stores only its SHA-256 hash and display prefix. App keys never authorize authoring.
Saving takes `{name, description, composition: {entry_points: [{id, kind,
release_id}]}, expectedRevision}`. The transaction rechecks ownership,
locks the App, rejects a stale revision, and derives retained dependency rows.
Cross-Project references fail database constraints and roll back the entire save.
Only composition changes increment `composition_revision`.

The eventual frozen manifest has schema version, Project/App identity, source
composition revision, entry points, and server-derived Agent/Skill/connection
closure. It contains neither secrets nor current credential generations.

Database migrations and browser regression tests are validated by GitHub Actions.
No hosted schema or data operations are performed during implementation.

## Frozen App execution (JES-1158)

`POST /api/apps/{appId}/preview/{entryPointId}/run` resolves the current saved
composition. `POST /api/apps/{appId}/releases/{version}/{entryPointId}/run`
resolves the frozen manifest and permits only its entry points. `{version}` is
the release version such as `v2`; the App release ID is also accepted. Both
resolve to one exact release, and production keys stay bound to that release. The
resource executor is shared with exact-release Playground testing; no working
graph, current model default, or live schema is substituted. Shared connection
credentials are resolved by the existing dispatch-time credential path.

Requests use `{threadId, input, model_strategy?, mcpHeaders?}` or
`{threadId, resume: {runId, interruptId, data}, model_strategy?, mcpHeaders?}`.
Skill entry points take `input` as a JSON object matching the Skill's trigger
and Agent entry points take text; see [Direct APIs](../runtime/direct-apis.md)
for the validation rules and `INVALID_INPUT` errors.
Released configuration and caller-supplied state are rejected. Skills return
completed/interrupted JSON; Agents stream `message`, `skill_interrupt`, `done`,
and `error` SSE events. Responses identify the run and selected target.

App runtime contexts are server-only and bind principal, Project, App, mode,
entry point, exact resource release, composition revision, and captured model
profile. Reusing a preview thread after a composition edit returns HTTP 409
`PREVIEW_COMPOSITION_CHANGED`. Changing target/profile returns
`RUNTIME_TARGET_MISMATCH`. Atomic claims serialize runs and only consume a
server-recorded pending run/interrupt pair. Headers must be supplied again on
resume and are validated before consuming an interrupt. Neither credentials nor
runtime header values are stored in contexts. Production conversations remain
pinned when working composition changes. File exports use private scoped paths.

## Automatic preview access (JES-1159)

Every App receives a preview URL and bearer credential immediately on creation,
even with an empty composition. Empty Apps return `APP_EMPTY` with instructions.
Preview keys are App-scoped and cannot invoke production or authoring endpoints.
Explicit malformed/invalid bearer credentials never fall back to a cookie session.
Author-session runs retain trusted-origin checks; API-key runs use scoped server
access and principal-specific throttling. Database claims recheck key validity
under lock so revocation racing with authorization cannot start a run.

`GET /api/projects/{projectId}/apps/{appId}/keys` returns key metadata and preview
URL, never token hashes. `DELETE .../keys/{keyId}` revokes a key. Keys cannot be
replaced in place: to replace a key, revoke it and issue a new one. Revoked keys
cannot be reactivated. The App editor provides preview execution, continuation/resume,
conversation reset, and declared runtime-header input. For a Skill entry point,
Preview loads the pinned Skill release's trigger and shows one required field per
trigger field (the same form as the Skill Playground) instead of a text box; it
sends the values as the `input` object and shows field errors without sending
an invalid request. Agent entry points and interrupt answers still take text.

Credential administration lives on the project's **Keys** page (`/projects/{projectId}/keys`),
backed by `GET /api/projects/{projectId}/keys`. It returns every App in the Project
with its releases (version, frozen entry-point aliases, and lifecycle status) and
the metadata of every preview and production key, never token hashes. The page
filters by App, by preview or release, and by active status; issues production
keys; creates a preview credential when an App has none active; and revokes keys.
The App editor's Preview tab and release views link to it pre-filtered.

If all preview keys were revoked, an owner can issue a new principal through
`POST .../keys` or **Create preview credential** on the Keys page. This never reactivates a
revoked key or transfers its conversation contexts.

## Production publication and access (JES-1160)

- `GET/POST .../apps/{appId}/releases` lists or publishes App releases.
- `GET .../apps/{appId}/releases/{releaseId}` reads its frozen manifest.
- `POST .../apps/{appId}/releases/{releaseId}/keys` takes
  `{label, allowedEntryPointIds: ["entry-alias"], expiresAt?}` and returns
  one-time access. Issuance requires a Published release (see JES-1261).

Publication accepts `{expectedRevision, changelog, releaseNotes}` from an owner
session. The server validates all selected releases, derives the complete closure,
and hashes the canonical secret-free manifest. One transaction rechecks ownership,
locks and revision-checks the App, verifies the derived closure against retained
working references, allocates a parent-scoped version, and inserts the manifest
and every reference together. Concurrent publications allocate distinct versions;
failed/stale publication cannot advance the allocator or leave partial records.
At least one entry point is required. Publication never changes working
composition or older releases, endpoints, or keys.

`POST .../apps/{appId}/release-notes` takes `{expectedRevision}` and returns a
drafted `{changelog, releaseNotes}` for the next release; it publishes nothing.
It rejects a stale revision (409) and an empty App, compares the saved
composition with the latest App release, and supplies the changelog summary and
release notes of each adopted Skill/Agent release (every release in an updated
entry point's version range) to the fast model as untrusted context. An unchanged
composition returns a fixed republish summary without calling a model. The App
editor's release composer requests a draft when it opens, or after the
composition is saved, and never replaces fields the author has typed in.

Production keys bind to one App release and a nonempty subset of its frozen
entry points. Database validation rejects absent grants and cross-Project
references. Targets/grants are immutable: issue a separate key to change grants.
Rotation/revocation use the same owner-only key endpoints as preview. V1 and V2
coexist and resolve their original Skill/Agent/connection chain. App release views
provide read-only inspection, notes, endpoints, and retirement, and link to the
release's production keys on the Keys page.

Old direct Skill/Agent run endpoints now return HTTP 410 INVOCATION_API_RETIRED.
The global runtime-token authorization module and required environment setting
are removed. Repository-owned Playground testing remains session-only and uses
its existing working/editor-draft/exact-release endpoints. Help, readiness, and
API/operator documentation describe App-scoped access. Existing migrations,
working resources, and test authentication architecture are preserved.

## Dependency visibility (JES-1163)

`GET /api/projects/{projectId}/releases/{skill|agent}/{releaseId}/relationships`
returns the selected version, latest released version, unpublished draft status,
exact released Agent/App consumers, and an Agent's pinned Skill statuses. Current
working revision is compared with the newest release's source revision, so an
available published update is distinct from unpublished edits. Owner RLS scopes
every query. Skill/Agent release inspectors link to their released consumers.

`GET .../apps/{appId}/dependencies` reports the saved composition's entry points
and transitive pinned Skill versions. In the App editor, an entry point whose
resource has a newer release shows an explicit **Update to vN** action that stages
that release in the working copy. Authors still review and save; no action
changes retained releases or auto-updates an Agent's Skill bindings. Keeping an
Agent's Skills current is the Agent's responsibility: create a new Agent release
with the newer Skill selection, then update to it in the App composition.

## Release retirement (JES-1261)

Release retirement replaces the earlier availability, deprecation, and sunset
controls (JES-1164). Releases show one of three lifecycle states: **Published**,
**Retiring**, or **Retired**. Lifecycle lives outside the immutable manifest/hash.

- `GET .../apps/{appId}/releases/{releaseId}/lifecycle` returns `{status,
  retire_at, retire_time_zone, retirement_started_at, retired_at,
  active_key_count}`. Reading settles a retirement that is already due.
- `POST .../releases/{releaseId}/retirement` takes `{deadline: null}` or
  `{deadline: {date: "YYYY-MM-DD", time: "HH:MM", timeZone: "<IANA zone>"}}`.
- `DELETE .../releases/{releaseId}/retirement` cancels an incomplete retirement.

An active production key is unrevoked and unexpired; a key without an expiry
counts as unexpired. Recent usage is irrelevant. Without active keys, retirement
completes immediately. With active keys, a future deadline in an explicit
timezone is required (`RETIREMENT_DEADLINE_REQUIRED`/`RETIREMENT_DEADLINE_INVALID`,
422). The server converts the wall-clock deadline to UTC and rejects times that
do not exist in the zone. The App release inspector shows the exact deadline and
the active key count before the author confirms.

Retirement immediately blocks production key issuance
(`APP_RELEASE_RETIRING`, 409). A scheduled deadline cannot be moved; authors
cancel and start again. Existing keys work until their own expiry, revocation, or
the deadline, whichever comes first. Revoking or expiring the last active key
completes retirement early. Cancelling reopens issuance; revoked or expired keys
stay that way.

At the deadline, run claims reject new invocation, continuation, and interrupt
resume with HTTP 410 `APP_RELEASE_RETIRED`, and the HTTP preflight does the same.
A `pg_cron` job (`complete-app-release-retirements`, every minute) revokes the
remaining keys as of the deadline and records completion. Retirement is final and
is enforced by a database trigger. Retired releases cannot receive production keys
or accept production execution. Already-dispatched work may finish.

Production keys accept an optional `expiresAt` (ISO timestamp with explicit
timezone) at issuance. Expiry is immutable after issuance; expired keys are
rejected at authorization and by the run claim.

Other App releases, App preview, and Playground testing are unaffected. Publishing
a newer release does not retire an older one. Configuration, release details,
history, and dependency reference rows are retained for inspection. Retirement
never permits deletion of retained dependencies or silently redirects a caller to
another release.

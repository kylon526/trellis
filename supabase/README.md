# Fresh live-runtime database baseline

The four `2026093012000*_live_*.sql` migrations recreate Trellis from an empty
Supabase database: extensions and utilities, owned resources, runtime persistence,
and explicit security grants and policies.

Organization → Project scopes independent Agents, Skills, Tools and
MCP Servers. Agents attach Skill IDs. Saved Skills retain their graph and an
authoring compilation artifact; each run compiles the current graph and current
Tool and MCP Server dependencies. No resource versions, Orchestrators, deployment
snapshots, promotion history, or runtime environments are created.

The baseline retains agent knowledge files and vectors, LangGraph checkpoints,
execution lineage and usage rollups, activity logging, and the private
`agent-outputs` bucket. Organization ownership defaults to `auth.uid()` and is
required. Child resources retain owner-scoped RLS; checkpoint and lineage tables
remain server-only. Generated exports retain per-user path policies.

`seed.sql` deliberately creates no ownerless resource hierarchy. The existing
local administrator script seeds authentication after local startup or reset;
application and E2E fixtures create owned resources using the final schema.

## Validation

GitHub Actions starts local Supabase, runs `npm run db:reset`, then runs
`npm run verify:live-schema` and `npm run verify:execution-lineage` before the
application build and full browser suite. The schema verifier rejects hosted
connection strings and checks retained tables, absent retired fields, access
grants, forced RLS, private storage, and checkpoint persistence. The lineage
verifier creates and cleans its own owned hierarchy and checks usage rollups.

Codex runs lint and TypeScript only. Database reset, migration execution, and
browser validation belong to GitHub Actions under the repository instructions.

This replaces the historical migration chain for fresh databases. It is not an
in-place upgrade for a database with the old history or existing records. Hosted
cutover requires a separately authorized operator plan. No hosted schema changes
are part of this project.

Future schema changes should append migrations after this baseline:

```bash
supabase migration new your_change_name
```

## Skill run checkpoints

`20261105120000_skill_run_checkpoints.sql` adds `skill_run_checkpoints` for the
in-house Skill executor that replaces LangGraph for Skills. A row exists only
while a run waits at an Interrupt and holds the run state and the Interrupt to
resume at. Completing, failing, or starting a new run on the thread removes it.
Like the LangGraph checkpoint tables, which Agents still use, the table is
server-only: client roles have no grants and the server reaches it over the
runtime database connection. `verify:live-schema` checks the grants, a write,
and that state must be a JSON object. Skill runs that were paused in LangGraph
checkpoints before this change cannot be resumed; start a new run instead.

## Agent releases (JES-1156)

`20261021120000_resource_runtime_contexts.sql` adds server-only release conversation
bindings and an atomic run/interrupt claim. The binding includes author, Project,
resource release, and captured model profile. Contexts retain referenced releases;
only pending checkpoint identity and active run state can change. Runtime header
values and credentials are not stored. App contexts remain subsequent work.
The schema verifier checks server-only grants and forced RLS; CI owns execution.

`20261021121000_runtime_context_project_owner.sql` corrects the release-run claim's
Organization ownership check to use `owner_user_id`, matching the live baseline.
It preserves the existing server-only function grants and runtime binding rules.

`20261020130000_atomic_hierarchy_deletion.sql` moves Project and Organization
deletion into invoker RPCs under the existing owner RLS. The retained-release
check, ordered child deletes, and parent deletes share one transaction, including
every Project of an Organization. If publication wins a race after the check,
the release foreign key aborts deletion and rolls back all earlier deletes. The
API returns 409 with the hierarchy intact. No server-role bypass or separate
committed child-deletion requests are used. Regression tests synchronize on a
real Agent row lock and publish a Skill release while deletion is waiting.

`20261020124000_agent_releases.sql` adds explicit working Skill-release pins,
their relational projection, Agent source revisions, immutable Agent snapshots,
and retained release references. Working JSON and dependency rows update in one
transaction; detaching a working Skill also removes its working pin. Existing
Agents retain empty bindings until authors explicitly choose releases. Publication
never selects a latest release or creates Skill releases implicitly. Composite
foreign keys reject wrong-Project and wrong-Skill bindings. Agent snapshots contain
resolved model profiles, generated routing/final-response prompts, and ordered
Skill release IDs. Retained Agent versions protect their Skill releases even after
working selections change. Hierarchy deletion rejects retained releases before
starting child deletion. GitHub Actions owns database and browser verification.

## Skill releases (JES-1155)

`20261020123000_skill_releases.sql` adds source revision tracking, monotonic
version allocation, immutable Skill snapshots, and Project-constrained retained
connection references. Existing working resources are preserved and start at
revision 1; no releases are created automatically. Authors read releases through
owner RLS, while only server-prepared publication can insert them. Configuration
changes and reference writes commit atomically. Existing migrations remain
unchanged; database/browser verification belongs to GitHub Actions. See
`docs/release/resource-releases.md` for API and snapshot details.

## Immutable MCP connections (JES-1153)

`20261020115000_mcp_header_upgrade_preflight.sql` runs before definitions become
immutable. Older APIs accepted reserved authentication/transport headers and
case-insensitive duplicates. The preflight stops with `MCP_HEADER_UPGRADE_REQUIRED`
and connection IDs before changing any data. Repair those declarations through
the existing application before retrying; use its built-in authentication scheme
for `Authorization` or `X-API-Key`. Pause MCP configuration writes during the upgrade.
The populated-database regression tests apply the actual preflight, immutability,
and Vault migrations and verify that failed preflight leaves definitions editable
and successful migration preserves encrypted credentials.

This preflight intentionally sorts before the unreleased connection migrations.
A local database that already applied this branch's later migrations needs
`supabase migration up --local --include-all` to record the additional preflight;
the repository's CLI version and the database's actual local connection settings
must still be used. No existing migration file is rewritten.

`20261020120000_immutable_mcp_connections.sql` converts existing custom header
declarations to explicit runtime sources and guards connection identity, Project,
name, endpoint, health URL, authentication scheme, and header definitions against
updates. Structural edits create a new connection ID. Operational status and
credential replacement are excluded from this configuration boundary. Header
definitions distinguish fixed non-secret values, shared credential fields, and
caller-supplied runtime values; callers cannot override fixed/authentication
headers. Existing Skill references keep the original connection ID. GitHub Actions
owns migration execution and API/database/browser regression validation.

## Shared connection credentials (JES-1154)

`20261020121000_shared_mcp_credentials.sql` moves existing connection tokens into
the baseline's [Supabase Vault](https://supabase.com/docs/guides/database/vault)
and removes the plaintext `mcp_servers.auth_token` column. The server-only
`mcp_connection_credentials` table references an encrypted Vault bundle. Creation
and initial credentials commit together; rotation locks the connection, replaces
the bundle, and increments its generation in one transaction. Public reads return
presence and generation only. Authenticated Project owners can replace credentials;
only the server role can decrypt them. Each MCP dispatch resolves the current
bundle, including discovery and resumed execution. No token cache is retained.
Vault encryption keys are managed by Supabase, outside this repository; no new
application secret is required. Migration execution, encryption/access checks,
and browser validation remain GitHub Actions responsibilities. Applying migrations
to a hosted database remains a separate authorized operator action.

`20261020125000_mcp_credential_metadata_grants.sql` restricts credential presence
and generation writes to the rotation transaction. Owners retain ordinary
connection creation and operation privileges. Every MCP dispatch validates its
stored endpoint before resolving credentials or making an outbound request,
including definitions created through direct database API calls.

## Node-owned Tools (JES-1109)

`20261013130000_node_owned_tools.sql` copies each library Tool into every
referencing Skill node under `data.tool`. Node IDs, positions, labels, mappings,
instructions, graph wires, and MCP references remain intact. Compiled artifacts
are cleared and regenerated from the saved graph on the next invocation. All
library records remain, including unused Tools, for recovery and export. Editing
or deleting a retained library Tool does not change an owned definition.

The conversion locks Skill and Tool writes and aborts atomically if a node has no
definition and its project-scoped Tool is missing. Repair unresolved references
before retrying. The application requires node-owned definitions; browser drafts and API payloads
that reference library Tools must be replaced with current graphs.
Back up the database and coordinate application downtime before an authorized
existing-database conversion. Rollback requires restoring the backup and prior
application. Hosted execution is separate operator work. GitHub Actions owns
the migration and transactional conversion regression test.

## Resource tags

`20261020122000_agent_model_configuration.sql` adds nullable Agent model JSON.
Existing Agents retain their current defaults; explicit configurations are
validated by the supported registry before API writes and execution.

`20261013140000_agent_tags.sql` extends the same columns, triggers, and constraints to Agents, defaulting existing Agents to no tags. Omitted API updates preserve existing values.

`20261006120000_resource_tags.sql` appends non-null `text[]` tags to Skills and Tools, defaulting existing resources to an empty list. Write triggers trim, lowercase, remove blanks, and deduplicate tags, including direct database writes. Tags belong to the resource's existing project scope; no shared tag registry is introduced. The live-schema verifier checks the columns and normalization functions, and browser/API coverage checks persistence and catalog display in GitHub Actions.

## Resource reference integrity

`20261007150000_resource_reference_integrity.sql` coordinates resource deletion and consumer writes with transaction-scoped advisory locks. Agent Skill IDs and all Skill graph Tool/MCP references, including disconnected nodes, acquire shared dependency locks before checking project-scoped existence. Deletion acquires the corresponding exclusive lock before checking consumers. Both checks run in invoker-scoped triggers under the existing RLS policies. Concurrent deletion either fails with blocking consumers (`P2001`, API 409), or commits before a consumer write rejects its missing dependency (`P2002`, API 400). Application preflight checks remain useful for errors and previews; the triggers enforce the final write.

These writes require READ COMMITTED isolation (PostgreSQL's READ UNCOMMITTED behaves identically); snapshot-isolated transactions fail with `40001` rather than check stale references after waiting. Existing dangling references are retained by the migration so users can inspect and repair them, while new attachments must exist in the same project. No hosted migration is applied by this change. GitHub Actions checks trigger installation and deterministic API concurrency tests for all three resource types, including consumer creation and updates.

## Organization → Project conversion (JES-1106)

`20261013120000_projects_under_organizations.sql` is an appended, in-place
conversion for databases already using the live baseline above. It also runs
after that baseline on fresh databases. Earlier migration files are unchanged.

The conversion runs transactionally, locks hierarchy and activity writes, adds
`projects.organization_id`, and copies each Project's Workspace Organization.
It retains Project IDs, names, descriptions, timestamps, resource IDs, Skill
attachments, knowledge files, runtime records, and project-scoped references.
Projects with the same name in different Workspaces remain distinct Projects.
It then replaces the owner helper joins and Project policy parent checks with
the direct Organization relationship, removes `workspace_id`, and drops the
Workspace table and helper. Organization ownership, resource policies, and
server-only runtime grants retain their existing boundaries. Historical
Workspace activity points to the same Organization and retains its original
Workspace ID, name, and description in `summary_json.former_workspace`.

The application now accepts `organization_id` when creating Projects and
`organizationId` when filtering them. The scope selector and fixtures use only
Organizations and Projects. Organization and Project selections use their own stored preferences.

Before an authorized conversion of an existing baseline database, an operator
must back up the database (including Workspace metadata), inspect the Project →
Workspace → Organization mapping, and coordinate application downtime with the
schema change. Unresolvable Project parents fail the migration; unexpected
Workspace dependencies fail its final drop because it does not use `CASCADE`.
Either failure rolls back the transaction. After conversion, verify Project and
resource IDs/counts, owner and non-owner access, reload selection, and deletion
previews before resuming traffic. A post-conversion rollback requires restoring
the pre-conversion database backup together with the prior application version.
This migration is not a conversion for databases predating the live baseline.
Hosted execution and cutover remain separately authorized operator work.

GitHub Actions owns migration execution, `verify:live-schema`, execution lineage,
and browser validation. `tests/e2e/specs/scoping/hierarchy-conversion.spec.ts`
reconstructs the deployed hierarchy from the actual migrations inside a unique,
transaction-scoped test schema. It checks preserved IDs/data, duplicate Project
names, retained audit history, owner CRUD, cross-user isolation, and atomic
failure for an orphan Project or unexpected Workspace dependency. The scoping
lifecycle suite covers direct
Organization/Project creation, editing, selection, reloads, and deletion.

## Apps and working compositions (JES-1157)

`20261027120000_apps_and_compositions.sql` adds owner-readable, server-written
Apps and retained working dependency projections. Creation commits the empty
App and hashed preview credential together. Saves lock and revision-check the
App and derive its Project-constrained transitive release/connection references
in one transaction. Keys are server-only; owners receive metadata through the
App APIs, never token hashes. See `docs/release/apps.md`.

`20261027121000_app_release_runtime.sql` adds immutable App manifest/reference
records and server-only App conversation contexts. Claims recheck App ownership,
key validity/grants when present, selected target, composition revision, and the
pending interrupt under locks. Configuration binding cannot be updated. The
publication API and external key authorization follow in JES-1159/JES-1160.

`20261027122000_app_key_rotation.sql` adds owner-checked atomic key replacement
and revocation. Rotation increments generation without changing target/grants
or principal identity. Runtime claims and changes share key-row locks.

`20261027123000_app_publication.sql` validates prepared manifests against the
locked working composition and database-derived reference closure before
allocating/inserting a release. Production-key insertion validates every grant
against that App release's entry points. Only server-validated owner
operations can publish or issue keys; authenticated users cannot submit snapshots
or invoke the publication, key-administration, or run-claim RPCs directly.

`20261027124000_app_release_consumer_indexes.sql` adds reverse reference indexes
for exact App release consumers of Agent/Skill releases and connections.

`20261027125000_app_release_lifecycle.sql` creates mutable owner-readable lifecycle
rows outside frozen manifests. Existing/new App releases initialize as active.
Owner-checked updates affect only one release; run claims lock and check the
current status/sunset before advancing any context. Retired or sunset releases
cannot start, continue, or resume. Existing publication/claim permissions and
retained release/reference records remain intact.

`20261103120000_app_release_retirement.sql` (JES-1261) replaces availability with
Published/Retiring/Retired retirement and enables `pg_cron`. Existing rows convert
as follows. Active and deprecated releases become Published. Explicitly retired
releases, or releases whose sunset has passed, become Retired, and their remaining
production keys are revoked. A future sunset becomes a Retiring deadline in UTC.
Production keys gain an optional immutable `expires_at`. Server-only RPCs start,
cancel, and settle retirement under the lifecycle row lock. Issuance, key changes,
and run claims take that lock before key rows. Issuance and rotation require
Published. Revoking the last active key completes a retirement. Claims reject
passed deadlines and expired keys. A trigger makes Retired final. The
`complete-app-release-retirements` cron job runs every minute as the migration
owner and revokes remaining keys at the deadline. The standalone
`update_app_release_lifecycle` RPC is removed. Applying this to a hosted database
remains a separately authorized operator action, and the hosted project must
permit the `pg_cron` extension.

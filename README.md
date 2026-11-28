# Agent Authoring

Visual, state-aware tooling for building, debugging, and running modular agentic systems with LangGraph.

## Development Setup

Use Node.js 22.13 or newer. The AI SDKs and Supabase client require Node.js 22;
GitHub Actions uses Node.js 22 for validation and CI repair.

Install dependencies:

```bash
npm install
```

Start the local Supabase stack:

```bash
npm run supabase:start
```

The repo-managed Supabase scripts pin the CLI version used by this project and disable Supabase telemetry for more stable local automation. Prefer them over a random global `supabase` install so local stack behavior matches CI.
That command also ensures the default local admin auth user exists:

- email: `kylon.tyner@jessaminelabs.com`
- password: `tr3llis-admin`

Print the local Supabase connection values:

```bash
npm run supabase:status -- -o env
```

Copy the local values you need into `.env.local` so the Next.js app points at your local Supabase instance instead of the hosted project.

Start the app:

```bash
npm run dev
```

The app runs on `http://localhost:3000`.

## Dependencies

`package-lock.json` pins the supported toolchain. Use `npm ci` to reproduce it.
ESLint remains on version 9, TypeScript on version 6, and the React Hooks lint
plugin is pinned through the package override to match the current Next.js lint
configuration.

## Playwright Setup

This repo includes a Playwright harness for end-to-end coverage against the local Next.js app.

Install the test browsers once:

```bash
npm run playwright:install
```

Before running E2E tests:

1. Start local Supabase with `npm run supabase:start`.
2. Point `.env.local` at the local Supabase instance.
3. The default local admin user is seeded automatically for the local stack: `kylon.tyner@jessaminelabs.com` / `tr3llis-admin`.
4. Playwright derives run-owned auth users from the default base email stem `admin@agent-authoring.test`.
5. If you want a different base email stem for Playwright-managed auth users, set `PLAYWRIGHT_AUTH_BASE_EMAIL`.
6. The Playwright harness generates and persists its own auth password under `tests/e2e/.local/playwright-admin-password.txt`.
7. The harness also maintains run metadata under `tests/e2e/.local/runs` so interrupted runs can be reclaimed safely on the next suite start.

Useful commands:

```bash
npm run test:e2e
npm run test:e2e:ci
npm run test:e2e:headed
npm run test:e2e:ui
npm run test:e2e:all
npm run test:e2e:smoke:all
npm run test:e2e:report
```

By default, Playwright builds the app and starts a dedicated production server on `http://127.0.0.1:3317`. It no longer silently reuses whatever is already listening on that port. If you intentionally want to target an already-running environment, set `PLAYWRIGHT_BASE_URL`. If `3317` is busy and you still want Playwright to manage its own server, set `PLAYWRIGHT_PORT` to another port explicitly.

The harness no longer relies on any shared long-lived Playwright auth user. Auth users, auth cache, and managed E2E fixture hierarchies are owned by the current run and reclaimed during setup or teardown.

Browser policy:

1. Chromium is the default authoring path and runs the full suite.
2. Firefox and WebKit are reserved for a smaller smoke subset under `tests/e2e/specs/smoke`.
3. Visual regression coverage is intentionally deferred until the core authoring flows stabilize.

## Database Workflow

This repo uses a fresh Supabase baseline for the live Agent and Skill model. The historical migration chain was replaced for fresh database creation; existing hosted databases require a separately authorized cutover plan.

Migration files live in `supabase/migrations/` and are applied in timestamp order.

Projects now belong directly to Organizations. The appended JES-1106 migration
converts existing live-baseline Projects in place while retaining their IDs and
resources. Hosted conversion remains separately authorized operator work.

For the Supabase-specific migration and conversion notes, see [supabase/README.md](./supabase/README.md).

Create a new migration:

```bash
npx supabase@2.120.0 migration new your_change_name
```

Add your SQL to the generated file, then rebuild the local database from migrations:

```bash
npm run db:reset
```

GitHub Actions performs this reset and verifies the final schema and lineage before running the application and browser suite. Codex validation remains limited to static checks under `AGENTS.md`.

Useful commands:

```bash
npm run supabase:start
npm run db:reset
npm run db:push
npm run migration:list
```

## Remote Deployment

Link the repo to your Supabase project:

```bash
npx supabase@2.120.0 login
npx supabase@2.120.0 link
```

Push pending local migrations to the linked remote project:

```bash
npm run db:push
```

Once you are using migrations, make schema changes through migration files rather than editing the remote database directly in the Supabase dashboard. That keeps the remote migration history in sync with the repo.

## Hosted Auth Policy

The canonical developer-facing auth overview lives in `docs/auth/access-model.md`.

In one sentence: hosted Trellis is internal-only, uses manual user provisioning plus email/password sign-in, and relies on owner-scoped RLS so each user only accesses their own data.

## Typical Dev Loop

1. Start local Supabase with `npm run supabase:start`.
2. Point `.env.local` at the local Supabase instance using `npm run supabase:status -- -o env`.
3. Run the app with `npm run dev`.
4. Create or edit migration files in `supabase/migrations/`.
5. Run `npm run db:reset` to apply migrations to a clean local database.
6. Test the app against the local stack.
7. Commit the migration files.
8. Run `npm run db:push` when you are ready to deploy schema changes to the linked remote project.

## Resource authoring and runtime

Immutable Skill/Agent release creation and explicit Agent Skill-version pins are
available through the [resource-release APIs](docs/release/resource-releases.md).
The [supported model registry](docs/authoring/supported-models.md) supplies authoring,
execution, and pricing. Skill/Agent editors provide release creation and read-only
inspection; exact-release invocation is available through session-only release
endpoints. Playground can explicitly select a released version, saved working
configuration, or a transferred editor draft. Its project resource list searches
names, descriptions, and tags and filters Skills/Agents. Returning from a test
restores that list; editor Test shortcuts return to the preserved editor draft.
Changing the selected target resets its conversation. External invocation uses App-scoped preview or frozen production-release endpoints.
The previous direct Skill/Agent invocation paths return HTTP 410.

The default landing page is Skills. Use Apps, Skills, MCP Servers, Agents, and Playground in primary navigation to edit project resources. Agents attach Skills through their standalone editor. Tools are created and edited inside Skill graph nodes and save with the Skill. Save changes to make them live on the next run; Playground selects saved Skills or Agents, while editor Test shortcuts transfer clearly identified unsaved snapshots and preserve the local editor draft on return. Simulations use saved MCP dependencies.

Project pages use `/projects/[projectId]/skills`, `/agents`, `/mcp-servers`, and `/analytics` under the same project prefix; resource editors append their resource ID. The URL determines the project, so bookmarks and separate tabs retain their scope. `/projects/[projectId]` redirects to that project's Skills catalog. Catalog entry points open the saved project selection; resource editors require their project-scoped URL. Without a selected project, the unscoped catalogs retain their project selection and creation panels. Account and Help pages remain global; API routes keep their existing paths.

Navigation retains the loaded Organization and Project hierarchy while refreshing it in the background. Hierarchy edits update that state directly or refresh it after saving. MCP configuration reads return saved data without probing remote servers; the MCP catalog and editor check health separately through the project-scoped `POST /api/mcp-servers/[id]/health` endpoint, so a slow health check does not block the page.

See [Direct runtime APIs](docs/runtime/direct-apis.md) for session and server-to-server invocation, streaming, interrupt resume, files, and MCP headers. App credentials are issued and revoked on the project Keys page and are scoped to one preview or release. See [Apps and publication](docs/release/apps.md).

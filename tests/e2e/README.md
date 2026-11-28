# Playwright E2E

This directory contains the shared Playwright harness and core application tests.

## Coverage scope

Keep representative coverage for authentication, project selection, creating and
saving agents and skills, graph connections, execution results, capability
configuration, live dependency resolution, and direct APIs. Include essential failure
paths such as missing required input and missing live dependencies.

Do not add tests for styling, exact layout, incidental copy, editor conveniences,
tag metadata and advanced filter permutations, or the absence of retired UI and
routes. Extend an existing core workflow when it can cover the same outcome. A
past bug alone is not a reason to add a separate test; the behavior must belong
to a core workflow.

Keep all retained coverage under `tests/e2e`, including direct compiler/runtime
checks, API and database integrity checks, migration safety, and authentication
harness checks. Before/after assertions should protect saved configuration,
draft isolation, rejected-write integrity, or resource deletion boundaries.

Authentication harness checks remain in place to protect run isolation and
password reuse. Agent playground tests stub model responses;
the deterministic skill test exercises execution without an external model.

## Structure

- `TAXONOMY.md`: Intended long-term category structure for Trellis end-to-end coverage.
- `FOUNDATION_TOPICS.md`: App-specific testing policies and decisions for isolation, server mode, execution coverage, and related topics.
- `fixtures.ts`: Import `test` and `expect` from here for common Studio fixtures.
- `pom/`: Page-object model layer split into shared app surfaces and route-level page files.
- `support/env.ts`: Central Playwright environment parsing and base URL defaults.
- `support/auth.ts`: Reusable auth helpers for worker-scoped stored sessions and explicit login-flow tests.
- `support/testData.ts`: Deterministic baseline scope definitions and fixture payload builders.
- `support/testDataApi.ts`: Admin-backed helpers for hierarchy bootstrap, isolated fixture creation, and deterministic teardown.
- `support/failurePolicy.ts`: Base page guard for unexpected console errors, page errors, request failures, and 5xx responses.
- `setup/`: One-time Playwright setup flows such as baseline hierarchy bootstrap.
- `specs/`: Product-aligned test folders, with `specs/smoke` reserved for cross-browser coverage.

## Local prerequisites

1. Run the local Supabase stack with `npm run supabase:start`.
2. Point `.env.local` at that local stack.
3. Install Playwright browsers once with `npm run playwright:install`.
4. The local stack seeds a default admin user automatically: `kylon.tyner@jessaminelabs.com` / `tr3llis-admin`.
5. The harness generates and persists its own Playwright auth password in `tests/e2e/.local/playwright-admin-password.txt`.
6. Playwright derives run-owned auth users from its default auth base email stem `admin@agent-authoring.test`.
7. If you want a different Playwright auth base email stem, set `PLAYWRIGHT_AUTH_BASE_EMAIL`.

Use the repo scripts instead of a global `supabase` binary when possible. They pin the CLI version that this harness has been validated against and disable Supabase telemetry for more stable automation runs.

Authenticated projects now use worker-scoped auth users and worker-scoped storage-state files under `tests/e2e/.auth`.
The harness derives auth identities per run and per worker, provisions those users automatically, and then reuses that worker's stored session only when it is still valid. If the file is missing, stale, or invalid, the harness recreates it automatically.
The harness also records run metadata under `tests/e2e/.local/runs` and reclaims stale abandoned runs without touching other active runs.
Before setup and after the suite completes, the harness reclaims the current run's Playwright-managed auth users, fixture hierarchies, and cached auth-state files.

The Playwright setup project no longer owns browser auth state or a shared baseline hierarchy. It now only reclaims the current run's managed harness state before the suite starts.

Shared authenticated fixtures lazily ensure a deterministic per-run baseline hierarchy for the currently authenticated Playwright user:

- Organization: `Playwright E2E Run <run-slug> Organization`
- Project: `Playwright E2E Run <run-slug> Project`

The shared authenticated fixtures also reset managed Playwright authoring records before each baseline-scope test inside that user's baseline project. Any skill, agent, tool, or MCP server whose name starts with `Playwright E2E Run <run-slug> ` is treated as test-managed data and can be deleted automatically.
Managed agents and project-local draft or selection state are also reset before authenticated baseline-scope tests.

## Conventions

- Default local runs use Chromium through `npm run test:e2e`, which now runs with 2 workers by default.
- The shared fixtures support `scopeMode: "baseline" | "isolated"`. Use `test.use({ scopeMode: "isolated" })` for specs that create or mutate authoring data so each test gets its own org/project hierarchy.
- Cross-browser coverage is limited to `tests/e2e/specs/smoke` and is available through `npm run test:e2e:all` or `npm run test:e2e:smoke:all`.
- Worker count is configurable through `PLAYWRIGHT_WORKERS`. The default Chromium runs now use `2` workers because the local Supabase auth service becomes unreliable under higher parallelism, while debug, headed, and UI entry points force `1` worker for easier inspection.
- Repeated runs against the same running server are supported only when you attach explicitly with `PLAYWRIGHT_BASE_URL`. Worker auth files are validated before reuse and recreated automatically when they have gone stale.
- When Playwright manages the app server itself, it uses a dedicated production server on `127.0.0.1:3317` so it does not contend with a normal dev server on `3000`.
- Playwright server readiness now probes the public `/api/health` route instead of `/login`, so harness startup is not blocked on Supabase auth responsiveness before the suite even reaches setup.
- Managed local runs fail fast when the configured Playwright port is already occupied. If you intentionally want to reuse an already-running app, set `PLAYWRIGHT_BASE_URL` instead of relying on implicit server reuse.
- Prefer `getByRole`, `getByLabel`, and `data-testid` locators over brittle CSS selectors.
- Keep tests deterministic. Create the data each spec needs instead of depending on mutable shared records.
- For authenticated specs, use the stored-session `authenticatedPage` fixture or the `app` fixture. Call `await loginToStudio()` only when a spec intentionally exercises the login flow itself.
- Prefer the `app` fixture for POM access. Example surfaces: `app.agents`, `app.agentDetails.editor`, `app.skills`, `app.skillDetails.editor`.
- Prefer the `testData` fixture for scope/bootstrap and authoring fixture setup. When a spec is running in isolated scope, `testData` binds automatically to that test's project. Example: `test.use({ scopeMode: "isolated" })` then `await testData.createNamespacedSkill("draft-save");`
- For isolated fixture records, prefer the namespaced helpers on `testData`, such as `createNamespacedSkill("draft-save")` or `createNamespacedTool("weather-tool")`. These names are scoped to the current test and are torn down automatically after the fixture completes.
- Use `scopeHierarchy` when a spec needs the currently active hierarchy, regardless of whether the test is using baseline or isolated scope. Keep `baselineHierarchy` for explicit shared-baseline assertions only.
- The base `failurePolicy` fixture is automatic. By default it fails tests on unexpected `console.error`, `pageerror`, failed requests, and 5xx responses. Use its `allow*` methods only for intentional negative-path assertions.
- Add POM files by product surface, not by individual test. Shared chrome belongs in `pom/components`; route wrappers belong in `pom/pages`.
- Organize specs by product area under `specs/`, and keep `specs/smoke` intentionally small.
- Visual regression coverage has been re-evaluated and is still deferred for now. Do not add screenshot baselines until the standalone resource editors stabilize.

App runtime tests create run-owned scoped credentials through the application. They exercise preview/production boundaries, publication, revocation, and version isolation without a global token. Model-free Skills provide deterministic API execution coverage; MCP transports are intercepted in integration fixtures.

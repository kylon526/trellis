# Playwright Foundation Topics

This document captures the app-specific testing decisions that matter before the Trellis suite grows.

## Isolation Policy

Broad Playwright parallelism is mostly a data-isolation problem.

In Playwright, increasing worker count does not just mean "more browsers at once." It means multiple specs can mutate application state at the same time. For Trellis, that state is not trivial. Tests can create or mutate:

- organizations
- projects
- agents
- skills
- tools
- MCP servers
- project-local selection state
- draft state stored in the browser

If two workers touch the same project, they can interfere with each other even when both specs are individually correct.

Common failure modes:

- one test deletes records that another worker still needs
- two specs create the same fixture name in the same project and collide
- a reset step clears the shared project while another worker is using it
- system-structure mutations change the tree shape another test is asserting against
- local browser state points the UI at a project or editor selection that another test did not intend

Those failures usually look like flaky tests:

- the spec passes on its own
- it fails only in full-suite runs
- it passes again on retry

That kind of flake is almost always a shared-state problem, not a browser problem.

For this app, the safe rule is:

- Default mutating specs to `test.use({ scopeMode: "isolated" })`.
- Reserve baseline scope for read-mostly checks, lightweight smoke coverage, or explicit shared-baseline assertions.

Why this matters:

- Authoring specs create and mutate agents, skills, tools, servers, and project-local state.
- If two workers touch the same project, they can race on tree mutations, selection state, cleanup, or fixture names.
- Tests that pass in isolation but fail in-suite are usually suffering from shared-state interference rather than browser instability.

Practical guidance:

- Treat isolation as the default mental model, not a fallback.
- Use `scopeHierarchy` when a spec needs the active org/project.
- Let `testData` create namespaced fixtures inside the currently bound isolated project.
- Do not add new reset-before-each-test logic against the shared baseline project for mutating suites.
- Treat `baselineHierarchy` as a deliberate exception path, not the default choice.

What "isolated" means in this repo:

- the fixture creates a fresh organization and project for the current test
- browser-local scope selection is primed to that project before the app boots
- namespaced test data is created inside that isolated project
- cleanup only removes records owned by that test

What "baseline" means in this repo:

- the fixture reuses a deterministic shared org/project
- managed baseline data is reset before the test runs
- the path is useful for fast smoke-style coverage
- the path is intentionally less safe for broad concurrent mutation

When to use each mode:

- Use `isolated` for authoring, capabilities, execution, and any spec that creates or edits real records.
- Use `baseline` for cheap route-render checks, auth checks, or explicit assertions about the shared deterministic seed.

The important architectural point is this:

- serial test safety is about deterministic reset
- parallel test safety is about ownership and isolation

Those are not the same thing. A suite can be perfectly stable at `workers: 1` and still be fundamentally unsafe at `workers: 4`.

## Server Mode

The harness currently runs against a production build that Playwright starts itself unless `PLAYWRIGHT_BASE_URL` is provided.

This is a separate foundational choice from isolation. Isolation is about **what data the tests touch**. Server mode is about **what application runtime the tests execute against**.

For Playwright, there are usually three broad ways to run the app under test:

- point tests at an already-running environment
- run against a local dev server
- let Playwright build and start a production server

This repo intentionally favors the third option for the default harness.

Why this is the default:

- Production mode is slower to start but more stable and closer to real deployed behavior.
- It avoids dev-server-specific timing noise, HMR behavior, and transient hydration quirks.
- That stability is valuable for a stateful app with a lot of API-driven screens.

Why server mode matters for Trellis specifically:

- many screens are API-driven and stateful, so timing instability can create noisy failures
- the app has scope-aware routing and persisted browser state, which is easier to reason about when the server runtime is stable
- execution, and authoring flows benefit from testing something closer to a deployed environment than a constantly recompiling dev process

What the current default does:

- Playwright builds the app with `next build`
- Playwright starts a dedicated production server on `127.0.0.1:3317`
- the suite targets that server unless `PLAYWRIGHT_BASE_URL` is explicitly set
- if that managed port is already occupied, the harness fails immediately instead of implicitly reusing the wrong app

That gives the suite a controlled runtime with fewer moving parts.

Tradeoff:

- startup is slower than a hot dev server
- ongoing test behavior is more predictable

For a real regression suite, that is usually the correct trade.

When to use another mode:

- Use the managed production server for CI and general regression runs.
- Use `PLAYWRIGHT_BASE_URL` only when intentionally targeting an already-running environment.
- If a dedicated dev-mode workflow is added later, keep it explicit rather than mixing dev and prod server expectations in the same command.

What to avoid:

- assuming a spec that passes against a local dev server is automatically stable in CI
- mixing dev-server runs and production-server runs under the same script name
- debugging flaky timing by changing server mode ad hoc instead of deciding which runtime the command is meant to validate

Recommended mental model:

- production server mode is the default validation runtime
- external base URL mode is an intentional override
- any future dev-server mode should exist as a separate, clearly named workflow for authoring convenience, not as the default contract of the suite

In short:

- isolation policy protects tests from each other
- server mode protects tests from runtime inconsistency

Both matter, but they solve different classes of problems.

## Auth Model

The harness now treats browser auth the same way it treats mutable test data: as something that needs ownership boundaries for parallel safety.

Old model:

- one shared stored session for every authenticated project
- one shared identity behind that stored session
- setup responsible for producing the auth artifact

Current model:

- each Playwright run owns its own auth namespace
- each Playwright worker gets its own auth user
- setup/bootstrap and explicit login flows use fresh run-owned auth users too
- each Playwright worker gets its own storage-state file
- existing worker auth state is reused only if it is still valid
- stale worker auth state is recreated automatically
- stale abandoned runs can be reclaimed without touching active runs
- the setup project only reclaims harness state; baseline data is created per authenticated Playwright user

Why this matters:

- Supabase sessions refresh over time
- sign-out and auth-recovery paths mutate local session state
- sharing one mutable session across workers creates avoidable flake in parallel runs and reruns

Practical guidance:

- Treat `tests/e2e/.auth/<run-slug>/*.json` as harness-managed cache files, not checked-in test fixtures.
- Treat `tests/e2e/.local/runs/*.json` as harness-managed run metadata, not checked-in fixtures.
- Do not reintroduce project-level `storageState` in `playwright.config.ts` for authenticated projects.
- Use `loginToStudio()` only for specs that intentionally validate the login UI.
- Keep worker auth provisioning in the fixture layer, not in the setup project.
- Do not reintroduce any shared long-lived Playwright auth user as a convenience shortcut.

The important distinction is:

- baseline setup is deterministic per-user data preparation
- auth setup is run-owned session ownership with worker-local stored state

Mixing those concerns makes reruns and parallelism less reliable.

## Execution-Test Support

Trellis is not just a CRUD authoring app. The product value is also in graph execution, state transitions, traces, and sandbox observability.

That means the suite will eventually need helpers for:

- creating minimal runnable agent/skill graphs
- invoking draft and environment run endpoints
- waiting for runs to complete deterministically
- asserting trace events, state updates, and final outputs
- comparing draft behavior against deployed behavior where relevant

Without this layer, the suite will over-test forms and under-test the actual system behavior users care about.

## Selector Policy

Use `data-testid` intentionally, not exhaustively.

High-value targets for this app:

- shell boundaries
- tree rows and inline structure actions
- editor toolbars and save controls
- sandbox, trace, and run-result surfaces
- direct Agent and Skill API controls
- dialogs with repeated controls or ambiguous text

Prefer role- and label-based locators first. Add test IDs when the surface is repeated, dynamic, or structurally brittle.

## UI vs API Setup Boundary

Use the API helper layer for setup and cleanup. Use UI only for the behavior under test.

That split matters here because:

- building authoring hierarchies entirely through the UI is slow
- repeated setup clicks add noise to runtime-focused specs
- API setup produces more deterministic fixture state

Good pattern:

- seed org/project context through fixtures
- create prerequisite entities with `testData`
- drive the UI only for the user flow being asserted

Bad pattern:

- use the UI to create five layers of prerequisite data before every assertion

## Failure Policy

The current default failure policy is intentionally strict:

- fail on unexpected `console.error`
- fail on `pageerror`
- fail on request failures
- fail on unexpected `5xx` responses

Questions to keep revisiting as the suite grows:

- should positive-path specs also fail on unexpected `4xx` API responses?
- should certain noisy backend or browser errors be centrally allowlisted?
- which negative-path specs need per-test allow rules rather than broad relaxations?

The policy should stay strict by default. Exceptions should be targeted and explicit.

## Retry Philosophy

Retries are useful in CI, but they should not become a substitute for isolation.

Recommended stance:

- retries in CI only
- no retries by default for local development
- treat repeated retry wins as evidence of flake to remove, not a success condition

In this app, retries can easily hide shared-state collisions or async timing problems in authoring flows.

## Coverage Philosophy

The suite should protect core application behavior. Browser tests verify
user-observable workflows, and direct logic, API, and database checks protect
the same functional contracts without reproducing browser setup.

For Trellis, that usually means:

- authoring journeys that mutate real project state
- execution journeys that produce observable traces or outputs
- scope changes that affect what the user can see or edit
- saved resource changes affecting the next invocation

Keep all of this coverage under `tests/e2e`, including lower-level graph logic,
transformations, pure validation rules, migration safety, and auth harness checks.
Avoid duplicate workflows, styling assertions, incidental copy, editor
conveniences, and assertions that only confirm a previous UI removal.

# GitHub Actions

This directory contains the repository’s automated validation workflows.

## Repository Validation

File: `repository-validation.yml`

Workflow name:

```text
Repository Validation
```

Required status check:

```text
Repository Validation / Validate application
```

This workflow is the authoritative integration and end-to-end validation
environment for Trellis.

Codex Cloud does not have Docker access and therefore does not run local
Supabase or Playwright. Codex Cloud performs static validation, creates a draft
pull request, and GitHub Actions performs environment-dependent validation.

## Triggers

The workflow runs when:

- A pull request is opened
- New commits are pushed to a pull request
- A pull request is reopened
- A draft pull request becomes ready for review
- A commit is pushed to `main`
- A developer starts it manually with `workflow_dispatch`

The workflow intentionally has no path filters.

If a workflow is configured as a required status check but path filtering causes
it to be skipped, GitHub can leave the required check pending. Running validation
for every pull request avoids that ambiguity.

## Pull-Request Validation

Every pull request runs:

1. Repository checkout
2. Node.js 22 setup
3. `npm ci`
4. Repository-wide ESLint
5. TypeScript type checking
6. Supabase CLI installation
7. Local Supabase startup
8. Migration and seed application
9. Local Supabase environment export, fresh database reset, schema and lineage verification
10. Playwright authentication preparation
11. Chromium installation
12. Next.js production build
13. Next.js production server startup
14. Application readiness check
15. Complete Chromium Playwright suite
16. Validation artifact upload
17. Local service cleanup

The primary end-to-end command is:

```bash
npm run test:e2e:ci
```

## Main-Branch Validation

Pushes to `main` run the same pipeline with broader browser coverage:

- Complete Chromium suite
- Firefox smoke tests
- WebKit smoke tests

Firefox and WebKit are limited by `playwright.config.ts` to tests under:

```text
tests/e2e/specs/smoke
```

## Supabase

The workflow uses the repository-managed local Supabase configuration.

It does not require or connect to a hosted Supabase project.

Supabase is started with:

```bash
npm run supabase:start
```

That command:

- Starts the local Supabase services
- Applies the checked-in migrations and seed configuration
- Ensures the default local administrator exists

After exporting the local connection settings, the workflow runs:

```bash
npm run db:reset
npm run verify:live-schema
npm run verify:execution-lineage
```

These checks use only the temporary local database. The schema verifier rejects
hosted connection strings; the lineage verifier creates and cleans its owned
fixture hierarchy.

The workflow exports these local values for the Next.js build and test process:

```text
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY
DATABASE_URL
```

These values belong only to the temporary local Supabase environment running
inside the GitHub Actions runner.

## Application Server

The workflow builds Next.js with:

```bash
npm run build
```

It then starts the production server at:

```text
http://127.0.0.1:3001
```

The workflow waits for this readiness endpoint:

```text
http://127.0.0.1:3001/login
```

Playwright receives the application address through:

```text
PLAYWRIGHT_BASE_URL=http://127.0.0.1:3001
```

Because `PLAYWRIGHT_BASE_URL` is provided, Playwright tests the server managed by
GitHub Actions rather than starting another server.

## Artifacts

Every run attempts to upload:

- Playwright HTML report
- JUnit results
- Playwright traces
- Failure screenshots
- Failure videos
- Next.js server log

Artifacts are retained for 14 days.

Open a workflow run in GitHub and download the artifact named:

```text
repository-validation-<run-id>-<attempt>
```

## Caching

The workflow caches:

- npm downloads
- Next.js build cache
- ESLint cache
- TypeScript incremental state
- Playwright browser binaries

Caches are invalidated when relevant lockfiles or configuration files change.

## Local Reproduction

Run static checks:

```bash
npm run lint
npx tsc --noEmit --pretty false
```

Run the complete local integration path:

```bash
npm ci
npm run supabase:start
npm run playwright:prime-auth-password
npm run build
npm run test:e2e:ci
npm run supabase:stop
```

Playwright normally manages its own local production server when
`PLAYWRIGHT_BASE_URL` is not set.

## Pull-Request Policy

A pull request is not fully validated until:

```text
Repository Validation / Validate application
```

passes.

Codex may create a draft pull request after its static checks pass, but it must
not claim that Supabase, builds, or Playwright passed until this workflow
completes successfully.

Required checks must not be skipped, weakened, or disabled to merge a change.

## CI Failure Follow-Up

When validation fails:

1. Open the workflow run.
2. Identify the first root-cause failure.
3. Download the artifacts when browser or server evidence is needed.
4. Return the PR to Codex through the associated Linear issue.
5. Ask Codex to inspect the failed check and update the existing PR branch.
6. Let this workflow rerun automatically.

Do not create a replacement pull request merely because CI failed.

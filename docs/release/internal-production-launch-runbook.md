# Internal Production Launch Runbook

## Goal

Provide one operational reference for Trellis's first internal production launch so the rollout, validation, monitoring, and rollback steps are repeatable.

## Scope

This runbook assumes:

- the release remains internal-only under the access contract in `docs/auth/access-model.md`
- the release-candidate validation record in `codex/internal-production-release/05-release-validation.md` is the gating evidence for launch readiness

This document does not replace those phase docs. It turns them into a launch-day sequence.

## Launch Record

Fill these values in the launch ticket before starting:

| Field | Value |
| --- | --- |
| Launch date | `TODO` |
| Release owner / commander | `TODO` |
| Validation operator | `TODO` |
| Vercel operator | `TODO` |
| Supabase operator | `TODO` |
| Rollback approver | `TODO` |
| Hosted Vercel project | `TODO` |
| Release-candidate URL | `TODO` |
| Production URL | `TODO` |
| Hosted Supabase project ref | `zaplyrwzvesachgjtuaf` |
| Internal test user email | `TODO` |

## Ownership

Use explicit role ownership even if one person holds multiple roles.

| Responsibility | Primary owner | What they do |
| --- | --- | --- |
| Go / no-go decision | Release owner | Starts launch, confirms prerequisites, approves rollback decisions |
| Hosted user provisioning and password resets | Supabase operator | Manages `Authentication > Users`, confirmed-user creation, resets, and revocation |
| Vercel deployment execution | Vercel operator | Confirms env vars, deployment health, runtime logs, and application rollback |
| Hosted schema and data mitigation | Supabase operator | Verifies migrations, reviews logs, handles targeted SQL mitigation or restore coordination |
| Manual validation | Validation operator | Runs the phase-5 walkthrough before and immediately after launch |
| Incident triage | Release owner | Routes app, auth, database, or model-runtime issues to the correct operator |

## Preconditions

Do not begin launch until all of the following are true:

- PRs 1 through 4 are merged and reflected in the deployed release candidate
- the phase-5 validation record is current for the release commit
- hosted Supabase migration history matches the repo
- the hosted auth settings still match `docs/auth/access-model.md`
- the release ticket includes the assigned humans for each launch role
- the internal test account exists and can sign in
- the rollback approver is reachable during the launch window

## Required Hosted Checks

Confirm these inputs before touching production traffic:

### Vercel

- the target deployment is the approved commit
- production environment variables are set for:
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - `DATABASE_URL` or `DB_URL`
  - `SUPABASE_SERVICE_ROLE_KEY`
  - `OPENAI_API_KEY`
- runtime settings remain aligned with phase 4:
  - execution routes use `runtime = "nodejs"`
  - execution routes use `maxDuration = 60`
- the production deployment shows healthy build completion before user validation begins

### Supabase

- the linked hosted project is `zaplyrwzvesachgjtuaf`
- migration history is aligned with the checked-in `supabase/migrations`
- `Authentication > Sign In / Providers` still matches the hosted auth settings doc
- the `agent-outputs` storage bucket exists with the authenticated owner-scoped policies
- no organizations remain with `owner_user_id is null`

## Launch Sequence

### 1. Confirm launch inputs

- confirm the values in `Launch Record`
- confirm the release commit, release-candidate URL, and production URL
- confirm the internal test user credentials are available to the validation operator

### 2. Re-check readiness

- open `https://<target-host>/api/health`
- require HTTP `200`
- require response `status = "ready"`
- if readiness is not healthy, stop and triage before any promotion or production alias change

### 3. Re-run the manual hosted walkthrough

Use the release-candidate URL and the internal test account to confirm:

- login works
- password change works from `/account/password`
- the user can create an organization and project
- normal authoring CRUD works
- Agent creation and Skill attachment work
- environment promotion works
- runtime execution works for the intended draft and deployed paths
- generated exports still upload and return signed URLs

If any of these fail, do not launch.

### 4. Promote or deploy the approved build

- use the normal Vercel production deployment flow for the approved commit
- record the deployment id, timestamp, and operator in the launch ticket
- do not change Supabase schema during this step unless a separately approved migration is part of the launch

### 5. Validate production immediately

After production points at the approved build:

- re-check `/api/health` on the production URL
- sign in with the internal test account
- perform one create flow in the authoring hierarchy
- perform one saved Agent or Skill API check
- perform one runtime execution check

### 6. Declare launch complete

- the release owner records the go-live time
- the release owner marks the sign-off checklist complete
- the team begins the launch-watch window

## Monitoring

### Vercel inspection points

Check these first for application issues:

- deployment status for the production deployment
- function logs for `/api/health`, login, authoring and direct execution routes
- spikes in `401`, `403`, `429`, and `5xx` responses
- environment-variable drift or missing-secret failures

### Supabase inspection points

Check these first for auth or data issues:

- project logs for Auth, Postgres, API, and Storage
- `Authentication > Users` for provisioning or password-reset issues
- schema or policy state if requests fail with permission or relation errors
- storage bucket access if generated export flows fail

### Healthy post-launch signals

The system is considered healthy when all of the following remain true during the launch-watch window:

- `/api/health` stays `200` and `ready`
- at least one internal user can sign in normally
- authoring CRUD succeeds without cross-user access leakage
- saved resource changes affect the next run
- draft execution works with a session-bound path
- direct Agent and Skill API-key runs work only with the configured global runtime token
- no repeated auth, RLS, storage, or checkpoint failures appear in logs

## Incident Triage

Use this table to decide where to look first.

| Symptom | First checks | Likely owner |
| --- | --- | --- |
| `/api/health` returns `503` | readiness payload details, Vercel env vars, database reachability, Supabase reachability | Vercel operator |
| Login fails | Supabase Auth user state, hosted auth settings, browser session cookies | Supabase operator |
| Authenticated CRUD returns `401` or `403` | route auth behavior, `owner_user_id`, RLS policy posture, wrong user/project ownership | Supabase operator |
| Runtime execution returns `500` | `OPENAI_API_KEY`, checkpoint database reachability, MCP target reachability, function logs | Vercel operator |
| Generated export fails | `agent-outputs` bucket, storage policies, signed URL generation | Supabase operator |
| API-key runtime call fails | App credential target/grants, App preview or release endpoint, revocation status | Vercel operator |

Escalation rule:

- if impact is limited and the fix is clearly forward-safe, prefer mitigation or forward-fix
- if impact affects login, authoring, or execution for all users and cannot be corrected quickly, prepare rollback immediately

## Application Rollback

Use this when the production deployment itself is bad but the database state remains acceptable.

1. The release owner calls the rollback decision.
2. The Vercel operator identifies the last known-good production deployment.
3. Roll production back using the normal Vercel rollback or redeploy flow for that deployment.
4. Record the rollback deployment id, time, and operator in the launch ticket.
5. Re-check `https://<production-host>/api/health`.
6. Re-run the minimum smoke:
   - login
   - one authoring read/write
   - one execution path
7. If the app is still failing, move to database mitigation triage.

Important:

- application rollback does not undo Supabase data mutations
- application rollback is only safe if the current schema remains compatible with the prior deployment

## Database Rollback Or Mitigation

Use this when the problem is caused by hosted schema state, RLS, storage policy posture, or bad production data.

Preferred order:

1. Stop further risky actions. Pause provisioning, validation, or production use if needed.
2. Determine whether the issue is:
   - data assignment drift such as missing or incorrect `owner_user_id`
   - auth configuration drift
   - storage policy drift
   - migration/schema drift
3. Apply the smallest safe mitigation first:
   - restore missing organization ownership assignments
   - transfer ownership before deleting or revoking a user
   - reapply the approved migration chain if the hosted project drifted
4. Re-test the failing user flow.

Use approved operator SQL or admin workflows for:

- owner backfill
- ownership transfer during offboarding
- owner constraint validation

Last resort:

- if the hosted database is materially broken and a forward-fix is unsafe, the Supabase operator coordinates a point-in-time restore or backup restore
- the release owner must approve this because a restore reverts all data changes after the selected recovery point

Do not use `db reset` against the hosted project as a routine rollback step.

## Sign-Off Checklist

- [ ] Launch roles are assigned to named humans in the launch ticket.
- [ ] Hosted Vercel project, release-candidate URL, and production URL are recorded.
- [ ] Hosted Supabase project ref `zaplyrwzvesachgjtuaf` is confirmed.
- [ ] Hosted auth settings still match `docs/auth/access-model.md`.
- [ ] Hosted migration history matches the repo.
- [ ] `/api/health` is `200` and `ready` on the release candidate.
- [ ] The hosted manual walkthrough passes on the release candidate.
- [ ] The production deployment is promoted from the approved commit.
- [ ] `/api/health` is `200` and `ready` on production after launch.
- [ ] Post-launch login, authoring and direct execution smoke checks pass.
- [ ] Launch-watch monitoring shows no release-blocking errors.
- [ ] Rollback owner and rollback path were confirmed reachable during the launch window.

## Deferred Follow-Up After Release 1

These items are intentionally not blockers for the first internal launch, but they should not remain unresolved for a broader release:

- replace the in-memory request limiter with a shared, durable limiter
- decide whether hosted automated smoke should become part of future release validation
- add a supported self-service password recovery flow if recovery emails are required
- add a deliberate shared-organization or membership model before broadening cross-user access
- revisit whether private-network MCP targets are needed in production

## Fresh baseline cutover prerequisite

P-JES-67 replaces the historical migrations with a fresh live-runtime baseline.
The schema steps in this runbook require a separately approved fresh-database
cutover plan; applying this baseline to an existing hosted database is not an
in-place upgrade. Application rollback must also account for the retired tables
and runtime routes. This implementation does not modify hosted schemas or data.

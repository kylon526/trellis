# Access Model

## One-Sentence Version

Hosted Trellis is an internal-only app where approved users sign in with email and password, and each user can only access the data they own.

## The Important Rules

- Hosted access is internal-only.
- Users are created by an operator. There is no public signup flow.
- Hosted users sign in at `/login`.
- Hosted users can change their password at `/account/password`.
- Normal app routes use the caller's Supabase session.
- Data access is enforced by owner-scoped RLS.
- Users do not share data by default.

## Mental Model

Normal app traffic works like this:

```text
user -> /login -> Supabase Auth session
     -> authenticated Next route
     -> session-scoped Supabase client
     -> owner-scoped RLS
```

In plain English:

- auth decides who the user is
- the app uses that user's session for normal work
- the database only returns rows owned by that user

## What A User Can Access

Each hosted user only gets access to their own:

- organizations
- projects
- Agents, Skills, Tools, and MCP Servers
- knowledge files and generated outputs

There is no shared organization or cross-user collaboration model in this release.

## Scoped App runtime access

App bearer credentials authorize invocation only. Preview keys bind to one App;
production keys bind to one immutable App release and a subset of its public
entry points. Server-side database/storage access follows validation of that
scope. Runtime claims recheck key validity and target grants under lock.

Keys cannot authorize CRUD, authoring, publication, or credential administration.
Author-session invocation retains owner RLS and trusted-origin checks. Explicit
invalid bearer credentials do not fall back to cookies. The global run token and
external direct Skill/Agent invocation routes are retired.

## What Is Not Supported

Hosted release 1 does not support:

- self-serve signup
- invites
- magic links
- self-service password recovery
- social auth
- SSO
- passkeys

If a user forgets their password, an operator resets it manually.

## Local vs Hosted

Local development is intentionally looser than hosted production:

- local signup is enabled
- local email confirmation is disabled
- local seeded admin and Playwright users are test-only

Do not reuse local or Playwright auth users in the hosted environment.

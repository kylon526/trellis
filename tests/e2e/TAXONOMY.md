# E2E Taxonomy

This document defines the intended top-level Playwright suite categories for Trellis.

The goal is to group specs by product behavior, not by generic frontend mechanics.

## Categories

- `smoke`
  Minimal cross-browser coverage that proves the app boots, auth works, and the most important surfaces still render.

- `catalogs`
  Catalog shell behavior, scope-aware catalog views, header/sidebar interactions, and project-level catalog routing.

- `authoring`
  Agents, Skills, attachments, and standalone editor workflows.

- `capabilities`
  Tools, MCP servers, and the configuration flows that extend what authored systems can call or connect to.

- `execution`
  Draft runs, environment runs, traces, sandbox behavior, state transitions, and observable execution output.


- `scoping`
  Organization and Project selection, creation, deletion, switching, and any tenancy-like scope behavior.

## Placement Rules

- Put a spec in the folder that matches the user-facing product surface it primarily verifies.
- Prefer `execution` over `authoring` when the value of the spec is runtime behavior rather than editing behavior.
- Prefer `scoping` over `catalogs` when the main assertion is about organization/project context instead of the shell itself.
- Keep `smoke` intentionally small. It is for confidence and speed, not broad coverage.

## Suggested Folder Shape

```text
tests/e2e/specs/
  smoke/
  catalogs/
  authoring/
  capabilities/
  execution/
  scoping/
```

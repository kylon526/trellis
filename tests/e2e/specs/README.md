# End-to-end specs

- `catalogs/`: Project context persistence and sign-out protection in the catalog shell.
- `authoring/`: Standalone Agent and Skill editors, graph creation, attachments, and unsaved changes.
- `capabilities/`: Tool and MCP Server configuration and lifecycle.
- `execution/`: Live dependency resolution, direct API guardrails, Skill and Agent playgrounds, dataflow, interrupts, response mapping, releases, and Apps.
- `scoping/`: Organization and Project CRUD and selection.
- `smoke/`: Core routes and authentication across supported browsers.

Browser and database checks belong in GitHub Actions. Fixtures retain run-owned users, resource data, cleanup, and harness-managed authentication state.

# Agents catalog

Open **Agents** in the primary navigation to manage the current project's Agents at `/projects/[projectId]/agents`. The catalog shows each Agent's name, description, and tags. Search by name, description, or tag and filter by a current-project tag; filters persist in the URL across reloads. **Create Agent** asks for a title and optional description; **Open Agent** opens `/projects/[projectId]/agents/[id]`, where you edit its name, description, behavior prompt, tags, and selected Skills. The back arrow (**Back to Agents**) in the editor header returns to the catalog and prompts to save or discard unsaved changes.

The editor uses the same compact workstation header as the Skill editor. It shows the current Agent name, including unsaved name changes, a version switcher, the **Configuration** and **Releases** tabs, the working-copy save state, and contextual actions. The tabs support arrow keys, Home, and End. On the working copy, **Test** opens the standalone Playground with the editor draft and **Save** saves it (Command/Ctrl S also saves). The Configuration tab groups General (name, description with **Generate**, tags), Behavior, and Skills. An empty name shows an inline message and disables **Save**. **Advanced configuration** starts collapsed, summarizes the current model, and reveals the Agent model settings.

The version switcher selects **Working copy** or an explicit release (`vN`). Choosing a release makes it page-wide context: Configuration shows that exact frozen release read-only, including its behavior prompt, pinned Skill releases, and captured model profiles. A banner identifies the release and offers **Back to working copy**; **Save** is hidden and **Test vN** opens Playground pinned to that release ID. While the release loads or if it fails, the editor shows loading or a retryable error and never the editable working copy. Changing tabs or versions keeps the working copy and its unsaved draft unchanged.

Deleting an Agent requires confirmation and leaves its Skills and other Agents intact. A Skill can be attached to multiple independent Agents. Loading and empty states are announced to assistive technology; load errors offer a retry action, and failed create or delete requests keep their dialogs open with an error. Switching projects opens the selected project's Skills catalog.

Browser coverage for navigation, project scoping, creation, standalone opening, deletion, and failure states runs in GitHub Actions. Agents execute their current saved configuration through the direct runtime APIs.

## Skill selection and saving

Search the current project's Skills by name, description, or tag, optionally filter by tag, and check any number of them. Selected Skills remain visible when filtering; uncheck a Skill or use its **Remove** button to detach it. The Skills section shows the selected count as the selection changes.

**Save** writes the identity, behavior prompt, and selected Skill IDs directly to the live Agent. Removing a selection does not delete the Skill. Saves reject missing Skills and Skills outside the current project. If a previously selected Skill is unavailable, it remains visible for explicit removal; a failed Skill-list request also preserves the selection and offers retry. A failed save keeps the draft and cancels navigation.

Regression coverage includes search, multiple selections, removal, reload persistence, immediate API reads of saved configuration, project scoping, save/discard navigation, and failure handling. Nested Agents and Orchestrators are outside this editor's scope. Explicit Skill versions are selected separately for release creation.

## Testing unsaved changes

**Test** opens the standalone **Playground** with a snapshot of the identity, behavior prompt, and Skill selection currently in the editor. The page identifies it as an editor draft. **Return to editor** restores the local editor draft. Sending a test message does not save the Agent; **Save** makes those values live afterward. An empty prompt or empty Skill selection is also tested as entered. Editing the Agent starts a fresh test conversation so previous results or interrupted Skills do not carry into the changed configuration.

The playground shows execution progress, final responses, and errors. Request failures, interrupted connections, and unavailable selected Skills produce feedback and leave the editor values intact for correction or retry. Testing adds no persisted draft, published version, or deployment environment.

Agent-playground coverage in GitHub Actions verifies unsaved request values, unchanged live records, saving after testing, fresh conversations after edits, and failure recovery. Local validation is limited to static checks.

The Skill picker shares search and tag matching with the Skills catalog. Search and tag filters combine; **Clear filters** recovers from empty results without changing selections. Available tags come only from current-project resources. The catalogs preserve search (`q`) and tag (`tag`) filters in the URL across reloads and support browser navigation. Picker filters remain local to the open Agent editor.

## Agent tags

Add comma-separated tags with Enter or **Add tag**, and remove individual tags in General. **Save** persists tags with the Agent; reload restores them. Tags trim whitespace, use lowercase, discard blanks, and deduplicate, following the Skill tag rules. Existing Agents default to no tags. API updates that omit tags preserve saved tags; an explicit empty array clears them. Catalog tag options come only from the current project, without a shared tag registry. GitHub Actions covers direct-write normalization, API persistence, editor add/remove/reload, combined search and filtering, and project isolation.

## Agent model selection

Open **Advanced configuration** and enable **Use a custom Agent model** to choose a supported model and reasoning
level. Saved choices survive partial updates, reloads, unsaved-draft testing, and
normal execution. Fast mode uses that same model with reasoning disabled; reasoning
mode uses its saved effort. With no explicit choice (`model: null`), the registry's
Agent default retains high effort in reasoning mode and none in fast mode. Clearing
the custom choice restores that behavior. Omitted API model updates preserve the
saved choice. Incompatible options fail validation without changing the Agent.

Release creation captures these resolved profiles so later registry changes cannot
retarget a stored release. The model registry documentation describes compatible
options and pricing; GitHub Actions owns API and editor regression validation.

## Skill release selections

Each attached Skill offers a **Release for ...** selector. Choose a specific
released version for Agent publication. An empty selector is retained until you
choose; newer Skill releases never advance a saved pin automatically. Saving
persists the bindings, and removing a Skill removes its working pin. Failed
version-list requests preserve selected pins and offer retry. Publication rejects
missing pins and releases belonging to another Skill or Project.

These selections prepare an immutable Agent release. Working-state Playground
tests still use working Skills until exact-release execution is introduced. Stored
Agent releases remain pinned when drafts, model defaults, or working selections
change. Create and inspect Agent releases from the editor's **Releases** tab; the
resource-release API documentation describes the available endpoints.

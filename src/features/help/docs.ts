export interface HelpTaxonomyItem {
  title: string;
  job: string;
  description: string;
}

export interface HelpFaqItem {
  question: string;
  answer: string;
}

export interface HelpShortcutItem {
  action: string;
  keys: string;
}

export const HELP_TAXONOMY: HelpTaxonomyItem[] = [
  {
    title: "Project",
    job: "The ownership boundary for shared resources and execution.",
    description:
      "Projects contain Agents, Skills, MCP Servers, and execution history. Skills own their Tool definitions. Most authoring and runtime APIs require an explicit projectId so execution stays bound to the correct system.",
  },
  {
    title: "Agent",
    job: "Reasons, plans, and delegates to assigned skills.",
    description:
      "An agent is defined by behavior instructions and a set of skills. It interprets a task, chooses the right deterministic skill, handles skill interrupts, and returns the final answer to the caller.",
  },
  {
    title: "Skill",
    job: "Executes deterministic graph workflows.",
    description:
      "A skill is a visual graph made from Trigger, Tool, MCP Action, Interrupt, and Response nodes. Typed pins define ordinary dataflow, while checkpointed run state supports routing and interrupts.",
  },
  {
    title: "Tool",
    job: "Runs a prompt and schemas owned by one Skill graph node.",
    description:
      "Create a Tool node inside a Skill graph and write its prompt in the inspector, inserting connected inputs where they belong. Connect values to Add input to create inputs, and use Add output on the node to define required outputs. Tool edits save with the Skill and expose results through typed pins.",
  },
  {
    title: "MCP Server",
    job: "Connects Trellis to external tools through Model Context Protocol.",
    description:
      "MCP servers expose remote actions through JSON-RPC tools/list and tools/call. Trellis stores server connection settings, supports none/API key/bearer auth, and can request runtime headers when a server requires them.",
  },
];

export const HELP_FAQS: HelpFaqItem[] = [
  {
    question: "Why won't my Skill save?",
    answer:
      "A valid skill graph must have exactly one Trigger, at least one Response, valid connections, and no missing Tool definitions or MCP servers. New skills start with only a protected Trigger. Add a Response and connect the execution path before saving changes in the editor, then finish any required node configuration.",
  },
  {
    question: "When do saved resource changes take effect?",
    answer: "The next run loads the current Agent, attached Skills, and node-owned Tool definitions and graph-referenced MCP Servers. Missing dependencies fail with an actionable error. Simulations use the editor draft and current saved dependencies.",
  },
  {
    question: "MCP Connection shows Error or Offline",
    answer:
      "Confirm the server URL and optional health URL are reachable from the Trellis server, auth settings are correct, and any required custom runtime headers are configured and supplied during testing or runtime calls.",
  },
  {
    question: "Why is a node receiving empty input?",
    answer:
      "Check that its input pin is connected and that the source runs earlier on the execution path. Data wires carry values but do not schedule nodes.",
  },
  {
    question: "How do I resume an interrupt?",
    answer:
      "Resume with the same threadId used for the paused run. Direct skill runs use resumeData. Agent runs use resume_skill_interrupt. Feedback is checkpointed internally and exposed through the Interrupt output pin.",
  },
];

export const HELP_SHORTCUTS: HelpShortcutItem[] = [
  { action: "Box-select multiple nodes", keys: "Hold Shift + Drag" },
  { action: "Delete selected node or edge", keys: "Backspace / Delete" },
];

export const HELP_AI_CONTEXT = `
TRELLIS PRODUCT MODEL
- Trellis is a visual, state-aware environment for building, debugging, and running modular agentic systems using LangGraph-style skill graphs.
- The top-level hierarchy is Organization -> Project. Projects contain independent Agent, Skill, and MCP Server catalogs. Agents attach Skills; Skill nodes own Tools and reference MCP Servers.
- Projects are the resource and ownership boundary. Most runtime calls require projectId and threadId.

AGENTIC TAXONOMY
- Project: Contains Agents, Skills, Tools, MCP Servers, and execution history.
- Agent: Reasons over a task and delegates deterministic work to assigned skills.
- Skill: A deterministic visual graph with typed pin dataflow, checkpointed run state, and observable execution traces.
- Tool: A prompt/template definition with input and output schemas owned by one Skill node. Create and edit it directly in the graph.
- MCP Server: External capability provider using Model Context Protocol. Trellis supports none, API key, and bearer auth plus configured runtime headers.

QUICK START
1. Select or create an Organization and Project.
2. Create reusable MCP Servers from their catalog and add Tools directly inside Skill graphs.
3. Create a Skill from Skills. New Skills contain a protected Trigger. Connect executable nodes and a Response as needed.
4. Create an Agent from Agents. Set behavior instructions and attach the Skills it can choose.
5. Open Playground from project navigation to test saved Skills or Agents, or use Test in an editor to test its unsaved draft. Return to editor preserves the local draft.
6. Call the direct Agent or Skill API to run saved configurations.

SKILL CONFIGURATION
- The Configuration tab exposes tags, title, and description. Advanced configuration starts collapsed and reveals model reasoning and persistence settings.
- The header version switcher selects the working copy or a release. Choosing a release shows its Graph and Configuration read-only; Back to working copy restores the unchanged draft.
- Existing stored Skill instructions remain active and are preserved when saving, although Logic & Reasoning is no longer an editable section.
- The Agent editor uses the same header with Configuration and Releases tabs. Choosing an Agent release shows its frozen configuration read-only.

SKILL CANVAS
- Supported node types: Trigger, Tool, MCP Action, Path Selector, Interrupt, Response, Unpack Object, Pack Object, Constant, Build Array, and Export File.
- Trigger exposes incoming payload fields through typed output pins. Add them with the Add output row on the Trigger node and edit names and types inline. Natural-language input can be extracted into the expected payload when configured.
- Tool nodes execute their own definitions. Their typed input and output pins define dataflow, and they use the Skill's reasoning level and runtime limits.
- MCP Action nodes call selected tools from configured MCP servers. Runtime can request configured custom headers. Structured results and JSON text content are normalized and exposed through the MCP response output pin.
- Interrupt nodes pause execution before the node, checkpoint feedback internally, and expose the resumed value through an output pin. Their author-written Prompt is the exact message shown while paused; connect values to Add input and insert them into the prompt, and they are filled in when the run pauses. No model writes the prompt.
- Path Selector nodes ask TypeSafe Jev one true/false question per ordered natural-language criterion, using only explicitly connected inputs, then execute the first route whose probability of being true is above 0.5. Each execution input and output pin accepts at most one edge; dragging a connected pin to a new destination replaces its previous edge. The Otherwise route executes when no conditional route is above 0.5 or a required input is unavailable. If Jev evaluation fails, the run fails.
- Response nodes return named values connected through their permanent Add input pin. Connections create typed inputs automatically, and disconnecting a value removes its generated input. Unpacked object properties use object_name plus an underscore and the property name, such as customer_name. Dragging Add input to blank canvas can create a connected string Constant. Below Add input, the separate Add file export pin can create a connected Export File node. Connect values to its permanent Add content pin to create named inputs, and configure its format there. PDF layout is deterministic: text renders as Markdown, and objects use a fixed heading-and-list template. Response returns exactly the connected values and never calls a model; add a Tool step before it to reformat values. Its output key defaults to file and follows the lowercase node name when renamed, just like Constant. Response generates the PDF, CSV, TXT, or Markdown file and returns its download URL.
- Pack Object nodes combine values connected through their permanent Add input pin into named properties on one object output. Dragging Add input to blank canvas can create a connected string Constant. Disconnecting a property wire removes that generated input.
- Build Array nodes collect values through a permanent Add input pin. Each generated input inherits its source variable's name, the first connection sets the item type for later inputs, and the array output exists only while at least one input is connected. Dragging Add input to blank canvas can create a connected Constant with the locked item type, or a string Constant before the type is set.
- Response nodes cannot have outgoing edges. Trigger cannot receive incoming edges.

STATE AND DATAFLOW
- Persisted data wires are the source of truth for ordinary node dataflow. Each source pin compiles to a private runtime channel, preventing unrelated outputs from colliding.
- Run state remains internal for checkpointing, conditional routing, errors, final responses, and interrupt resume.
- Response inputs declare named output fields. Their connected values are returned directly, and missing required values fail explicitly. Use Unpack Object to extract nested fields.
- Every pin channel replaces its previous value, including arrays and objects.

PROMPTING AND ROUTING
- Agents should be prompted as managers that delegate deterministic work to Skills.
- Agent behavior prompts should define persona, constraints, and skill-use rules.
- Path Selectors evaluate ordered criteria with Jev against connected inputs and include an Otherwise route.

MODELS
- Skills use a shared supported-model registry. GPT-6 Luna is the default; Advanced configuration offers model and compatible reasoning choices.
- Skill reasoning effort defaults to none and can be set to low, medium, high, extra high, or maximum. The default temperature is 0.7 and the default max tokens is 4096.
- The Help AI Helper uses the Help default from the shared model registry (GPT-6 Luna).

TESTING AND TRACES
- Skill playgrounds expose chat and state inspection, node start/end events, state updates, edge traversal, tool start/end, and interrupt resume.
- Agent playgrounds show chat-style results and delegation traces into skills.
- Agent playground run modes are standard, debug, and verbose. Verbose includes skill node/tool internals.

APP RUNTIME AND API INTEGRATION
- Create an App, choose explicit Skill/Agent releases, and assign entry-point aliases. Preview follows the saved working composition; production uses a frozen App release.
- The Keys page in the sidebar manages App credentials: issue production keys for a Published release with permitted entry points and an expiry, create a preview credential when an App has none active, filter by App, release, or status, and revoke keys. A key is shown once, at issuance.
- POST /api/apps/[appId]/preview/[entryPointId]/run uses an App preview credential or owner session.
- POST /api/apps/[appId]/releases/[version]/[entryPointId]/run uses a production credential bound to that release and a permitted entry point. [version] is the release version such as v2; the release ID is also accepted.
- Send { threadId, input, model_strategy?, mcpHeaders? }. Agent model profiles must be captured in the release. Connection headers are keyed by connection UUID.
- Skills return completed/interrupted JSON. Agents stream message, skill_interrupt, done, and error events. Resume with { threadId, resume: { runId, interruptId, data } }; never submit graph state.
- Session calls require trusted origins. Server callers use Authorization: Bearer with an App credential. Invalid bearer credentials never fall back to cookies. Keys cannot author resources or manage credentials.
- Preview composition changes require a new conversation. Production conversations stay on their release. Credential rotation does not change frozen configuration. App execution is throttled to 20 requests per minute per principal with Retry-After guidance.
- Old direct Skill/Agent run routes and the global run token are retired. Working/editor-draft and exact-resource-release tests remain session-only in Playground.

TROUBLESHOOTING
- Skill save failures: verify exactly one Trigger, at least one Response, valid graph connections, and Tool definitions and existing referenced MCP servers.
- MCP errors: verify URL, auth, health, network reachability, and required runtime headers.
- Empty node inputs: verify mappings and earlier memory writes.
- Interrupt resume failures: use the same threadId and the correct resume payload shape.
- Infinite loops: make agent prompts forbid repeated failing actions and ensure Path Selector routes eventually reach a terminal Response.

SHORTCUTS
- Box-select multiple nodes: Hold Shift + Drag.
- Delete selected node or edge: Backspace / Delete.
`;

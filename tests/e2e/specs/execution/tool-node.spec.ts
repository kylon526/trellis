import { test, expect } from "@playwright/test";
import type { SkillReleaseManifest, ToolManifestNode } from "@/src/features/authoring";
import { createToolNode } from "@/src/features/execution/skills/runtime/nodes/tool-node";
import { SKILL_ENGINE_PROMPTS } from "@/src/features/execution/skills/runtime/prompts";
import { parsePromptTemplate, renderPromptTemplate } from "@/src/features/execution/skills/runtime/prompt-template";
import type { CompiledManifest, NodeContext } from "@/src/features/execution/skills/runtime/types";
import type { ExecutionLineage } from "@/src/infrastructure/persistence/execution-lineage";

type OpenAiRequest = {
  model: string;
  input: string;
  reasoning: { effort: string };
  max_output_tokens?: number;
  text: { format: { type: string; name: string; strict: boolean; schema: { required?: string[] } } };
};

const toolNode: ToolManifestNode = {
  id: "tool",
  type: "tool",
  position: { x: 0, y: 0 },
  data: {
    label: "Summarize",
    input_mapping: { topic: "topic_channel" },
    output_mapping: { summary: "summary_channel", score: "score_channel" },
  },
};

function manifest(tool: Partial<CompiledManifest["resolved_skills"][string]> = {}): CompiledManifest {
  return {
    metadata: { skill_id: "tool-test", description: "" },
    engine: { model: { model_name: "gpt-6.1-terra", temperature: 0, reasoning_effort: "medium" }, system_prompt: "", state_schema: {} },
    engine_prompts: { ...SKILL_ENGINE_PROMPTS },
    resolved_skills: { tool: {
      name: "Summarize order",
      prompt_template: "Summarize {topic} for {{audience}}.",
      input_schema: { topic: "string" },
      output_schema: { summary: "string", score: "number" },
      ...tool,
    } },
    resolved_mcp_servers: {},
    graph_topology: { nodes: [toolNode], edges: [] },
  } as unknown as CompiledManifest;
}

const lineage: ExecutionLineage = {
  sessionId: "session", scopeId: "parent-scope", parentScopeId: null, threadId: "thread", projectId: "project",
  actorId: "actor", actorType: "user", requestId: "request", rootActionType: "skill_run", rootActionLabel: "Skill",
  scopeType: "skill_run", entityType: "skill", entityId: "skill", displayName: "Skill", sequenceNo: 1,
};

const models: Array<string | undefined> = [];
function context(compiled: CompiledManifest, extra: Partial<NodeContext> = {}): NodeContext {
  return {
    manifest: compiled, runtimeMcpServers: {}, runtimeMcpHeaders: {}, edges: [], getLabel: id => id,
    globalPersona: "\n--- GLOBAL INSTRUCTIONS ---\nBe brief.\n",
    reporter: { onNodeStart: (_node, model) => { models.push(model); }, onNodeEnd: (_n, _u, _r, _f, model) => { models.push(model); } },
    ...extra,
  };
}

const completed = (output: unknown, extra: Record<string, unknown> = {}) => Response.json({
  status: "completed",
  model: "gpt-6.1-sol",
  output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: JSON.stringify(output) }] }],
  usage: { input_tokens: 1200, input_tokens_details: { cached_tokens: 200 }, output_tokens: 300,
    output_tokens_details: { reasoning_tokens: 100 }, total_tokens: 1500 },
  ...extra,
});

const originalFetch = globalThis.fetch;
const savedEnv = { ...process.env };
let openAi: Array<{ authorization: string | null; body: OpenAiRequest }> = [];
let supabase: Array<{ method: string; table: string; body: Record<string, unknown> | undefined }> = [];
let responses: Array<() => Response> = [];

function stub(...next: Array<() => Response>) {
  responses = next;
  openAi = [];
  supabase = [];
}

test.beforeEach(() => {
  process.env.OPENAI_API_KEY = "test-only-no-network";
  delete process.env.OPENAI_BASE_URL;
  delete process.env.OPENAI_ORG_ID;
  delete process.env.OPENAI_PROJECT_ID;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only-no-network";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-only-no-network";
  models.length = 0;
  stub();
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.href === "https://api.openai.com/v1/responses") {
      openAi.push({ authorization: new Headers(init?.headers).get("Authorization"), body: JSON.parse(String(init?.body)) });
      const next = responses.shift();
      if (!next) throw new Error("Unexpected extra model request.");
      return next();
    }
    if (url.pathname.startsWith("/rest/v1/")) {
      const table = url.pathname.slice("/rest/v1/".length);
      const method = init?.method ?? "GET";
      supabase.push({ method, table, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const objectResponse = (new Headers(init?.headers).get("Accept") ?? "").includes("vnd.pgrst.object");
      const row = (value: Record<string, unknown>, status = 200) => Response.json(objectResponse ? value : [value], { status });
      if (table === "execution_scopes" && method === "GET") return row({ id: "parent-scope", sequence_no: 1 });
      if (table === "execution_scopes" && method === "POST") return row({ id: "tool-scope", session_id: "session",
        parent_scope_id: "parent-scope", thread_id: "thread", scope_type: "tool_run", entity_type: "tool", entity_id: "tool",
        display_name: "tool", sequence_no: 2 }, 201);
      if (method === "PATCH") return new Response(null, { status: 204 });
      if (table === "cost_events") return new Response(null, { status: 201 });
    }
    throw new Error(`Unexpected outbound request to ${url.href}.`);
  };
});

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env = { ...savedEnv };
});

test("prompt templates follow f-string rules", () => {
  const nodes = parsePromptTemplate("Use {topic} and {data} with {{literal}} braces.");
  expect(renderPromptTemplate(nodes, { topic: "Avery", data: { total: 2 } }))
    .toBe('Use Avery and {"total":2} with {literal} braces.');
  expect(() => renderPromptTemplate(nodes, { topic: "Avery" })).toThrow("(f-string) Missing value for input data");
  expect(() => parsePromptTemplate("Unclosed {topic")).toThrow("Unclosed '{' in template.");
  expect(() => parsePromptTemplate("Stray } brace")).toThrow("Single '}' in template.");
});

test("a Tool calls the Responses API directly, maps structured output, and records its run and cost", async () => {
  const compiled = manifest({ model: { provider: "openai", model_name: "gpt-6.1-sol", reasoning_effort: "high", temperature: 0.2, max_tokens: 2000 } });
  stub(() => completed({ summary: "Two items, shipped.", score: 4 }));

  const result = await createToolNode(toolNode, context(compiled, { executionLineage: lineage }))({ topic_channel: "Avery's order" });

  expect(result).toEqual({ summary_channel: "Two items, shipped.", score_channel: 4 });
  expect(openAi).toHaveLength(1);
  const [{ authorization, body }] = openAi;
  expect(authorization).toBe("Bearer test-only-no-network");
  expect(body.model).toBe("gpt-6.1-sol");
  expect(body.reasoning).toEqual({ effort: "high" });
  expect(body.max_output_tokens).toBe(2000);
  expect(body.input).toContain("Summarize Avery's order for {audience}.");
  expect(body.input).toContain("Be brief.");
  expect(body.input).toContain('"topic": "Avery\'s order"');
  expect(body.text.format).toMatchObject({ type: "json_schema", name: "Summarize_order", strict: true });
  expect(body.text.format.schema.required).toEqual(["summary", "score"]);
  expect(models).toEqual(["gpt-6.1-sol", "gpt-6.1-sol"]);

  expect(supabase.map(({ method, table }) => `${method} ${table}`))
    .toEqual(["GET execution_scopes", "POST execution_scopes", "POST cost_events", "PATCH execution_scopes"]);
  expect(supabase[1].body).toMatchObject({ session_id: "session", parent_scope_id: "parent-scope", scope_type: "tool_run", entity_id: "tool" });
  const cost = supabase[2].body!;
  expect(cost).toMatchObject({ session_id: "session", scope_id: "tool-scope", provider: "openai", model: "gpt-6.1-sol",
    prompt_tokens: 1200, cached_prompt_tokens: 200, completion_tokens: 300, reasoning_tokens: 100, total_tokens: 1500 });
  expect(cost.amount_usd).toBeCloseTo(0.00502, 8);
  expect(supabase[3].body).toMatchObject({ status: "completed" });
});

test("Tools inherit the Skill model in drafts and use the captured adapter in releases", async () => {
  stub(() => completed({ summary: "ok", score: 1 }), () => completed({ summary: "ok", score: 1 }));

  await createToolNode(toolNode, context(manifest()))({ topic_channel: "x" });
  expect(openAi[0].body).toMatchObject({ model: "gpt-6.1-terra", reasoning: { effort: "medium" } });

  const frozenManifest = { effective_models: { tools: { tool: {
    provider: "openai", modelName: "gpt-6.1-sol", useResponsesApi: true, reasoning: { effort: "low" }, maxTokens: 512,
  } } } } as unknown as SkillReleaseManifest;
  await createToolNode(toolNode, context(manifest(), { frozenManifest }))({ topic_channel: "x" });
  expect(openAi[1].body).toMatchObject({ model: "gpt-6.1-sol", reasoning: { effort: "low" }, max_output_tokens: 512 });

  const unsupported = { effective_models: { tools: { tool: {
    provider: "openai", modelName: "gpt-6.1-sol", useResponsesApi: false, reasoning: { effort: "low" },
  } } } } as unknown as SkillReleaseManifest;
  expect(() => createToolNode(toolNode, context(manifest(), { frozenManifest: unsupported }))).toThrow("stored model adapter is unsupported");
});

test("invalid output and transient errors are retried, at most three attempts in total", async () => {
  const run = createToolNode(toolNode, context(manifest()));

  stub(() => completed({ summary: "missing score" }), () => completed({ summary: "ok", score: 2 }));
  await expect(run({ topic_channel: "x" })).resolves.toEqual({ summary_channel: "ok", score_channel: 2 });
  expect(openAi).toHaveLength(2);

  stub(() => new Response(null, { status: 429, headers: { "Retry-After": "0" } }), () => completed({ summary: "ok", score: 3 }));
  await expect(run({ topic_channel: "x" })).resolves.toEqual({ summary_channel: "ok", score_channel: 3 });
  expect(openAi).toHaveLength(2);

  const notJson = () => Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: "not json" }] }] });
  stub(() => completed({ summary: 1, score: "x" }), notJson, () => completed({ summary: "still", score: "wrong" }));
  const failed = await run({ topic_channel: "x" });
  expect(openAi).toHaveLength(3);
  expect(failed.__error__).toMatch(/^Tool Summarize order failed execution: Tool Summarize order returned output that does not match its schema \(score\)\. Gave up after 3 attempts\.$/);
});

test("non-retryable failures stop after one attempt and mark the Tool run failed", async () => {
  const run = createToolNode(toolNode, context(manifest(), { executionLineage: lineage }));

  stub(() => Response.json({ error: { message: "Invalid schema for response_format." } }, { status: 400 }));
  expect((await run({ topic_channel: "x" })).__error__).toContain("failed (HTTP 400): Invalid schema for response_format.");
  expect(openAi).toHaveLength(1);
  expect(supabase.at(-1)).toMatchObject({ method: "PATCH", body: { status: "failed" } });

  stub(() => completed({}, { status: "incomplete", incomplete_details: { reason: "max_output_tokens" } }));
  expect((await run({ topic_channel: "x" })).__error__).toContain("reached its output token limit");
  expect(openAi).toHaveLength(1);

  stub(() => Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "Cannot help." }] }] }));
  expect((await run({ topic_channel: "x" })).__error__).toContain("was refused by the model: Cannot help.");
  expect(openAi).toHaveLength(1);

  delete process.env.OPENAI_API_KEY;
  stub();
  expect((await run({ topic_channel: "x" })).__error__).toContain("OPENAI_API_KEY");
  expect(openAi).toHaveLength(0);
});

test("free-form output fields are requested without strict mode and still validated", async () => {
  stub(() => completed({ details: { anything: [1, 2] } }));
  const compiled = manifest({ output_schema: { details: "object" } });
  const node = { ...toolNode, data: { ...toolNode.data, output_mapping: { details: "details_channel" } } };

  await expect(createToolNode(node, context(compiled))({ topic_channel: "x" }))
    .resolves.toEqual({ details_channel: { anything: [1, 2] } });
  expect(openAi[0].body.text.format.strict).toBe(false);
});

test("a prompt that references an unavailable input fails the run before any model call", async () => {
  stub();
  await expect(createToolNode(toolNode, context(manifest()))({})).rejects.toThrow("(f-string) Missing value for input topic");
  expect(openAi).toHaveLength(0);
});

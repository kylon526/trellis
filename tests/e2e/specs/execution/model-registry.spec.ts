import { test, expect } from "@playwright/test";
import { ChatOpenAI } from "@langchain/openai";
import { createDefaultModelConfig, SUPPORTED_MODELS, getRegisteredModelPricing } from "@/src/features/authoring";
import { getExecutionModelOptions } from "@/src/features/execution/shared/openai-execution-model";

test("supported models serialize their reasoning options through the installed SDK", async () => {
  for (const model of SUPPORTED_MODELS) {
    for (const effort of model.reasoning) {
      const config = createDefaultModelConfig({ model_name: model.id, reasoning_effort: effort, max_tokens: 1024 });
      const requests: Record<string, unknown>[] = [];
      const llm = new ChatOpenAI({
        apiKey: "test-only-no-network", modelName: config.model_name,
        ...getExecutionModelOptions(config.model_name, config.temperature, config.reasoning_effort, config.max_tokens),
        configuration: { fetch: async (_url, options) => {
          requests.push(JSON.parse(String(options?.body)));
          return Response.json({ id: "resp_test", object: "response", created_at: 1, status: "completed", model: model.id,
            output: [{ id: "msg_test", type: "message", role: "assistant", status: "completed",
              content: [{ type: "output_text", text: "ok", annotations: [] }] }],
            usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } });
        } },
      });
      expect((await llm.invoke("Reply ok")).text).toBe("ok");
      expect(requests).toHaveLength(1);
      expect(requests[0]).toMatchObject({ model: model.id, reasoning: { effort }, max_output_tokens: 1024 });
      expect(requests[0]).not.toHaveProperty("temperature");
    }
  }
});

test("invalid models and incompatible options fail without silently replacing the selection", () => {
  expect(() => createDefaultModelConfig({ model_name: "not-a-model" })).toThrow(/Unsupported model/);
  expect(() => createDefaultModelConfig({ model_name: "gpt-6.1-sol", reasoning_effort: "minimal" as never })).toThrow(/does not support/);
  expect(() => createDefaultModelConfig({ max_tokens: 128001 })).toThrow(/Maximum output/);
  expect(() => getExecutionModelOptions("gpt-6.1-sol", 0.7, "minimal" as never)).toThrow();
  expect(createDefaultModelConfig({ model_name: "gpt-6.1-terra", temperature: 0 }).model_name).toBe("gpt-6.1-terra");
});

test("retired models remap to their replacements and Sol falls back from none to low", () => {
  expect(SUPPORTED_MODELS.map(model => model.id)).toEqual(["gpt-6-luna", "gpt-6.1-terra", "gpt-6.1-sol"]);
  expect(createDefaultModelConfig({ model_name: "gpt-5.6-luna", reasoning_effort: "high" })).toMatchObject({ model_name: "gpt-6-luna", reasoning_effort: "high" });
  expect(createDefaultModelConfig({ model_name: "gpt-5.4" }).model_name).toBe("gpt-6-luna");
  expect(createDefaultModelConfig({ model_name: "gpt-5.6-terra" }).model_name).toBe("gpt-6.1-terra");
  expect(createDefaultModelConfig({ model_name: "gpt-5.6-sol", reasoning_effort: "none" })).toMatchObject({ model_name: "gpt-6.1-sol", reasoning_effort: "low" });
  expect(createDefaultModelConfig({ model_name: "gpt-6.1-sol" }).reasoning_effort).toBe("low");
  expect(getExecutionModelOptions("gpt-6.1-sol", 0.7, "none").reasoning).toEqual({ effort: "low" });
  expect(getRegisteredModelPricing("gpt-5.6-luna")).toBeNull();
});

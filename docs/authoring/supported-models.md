# Supported models

The registry in `src/features/authoring/model-registry.ts` supplies model IDs,
capabilities, reasoning choices, defaults, and standard text-token pricing to
authoring, execution, and cost reporting. Verified against official OpenAI
documentation on November 3, 2026:

| Model | Input / cached input / output USD per million tokens | Reasoning |
| --- | --- | --- |
| [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) | 0.10 / 0.01 / 0.50 | none, low, medium, high, xhigh, max |
| [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) | 1.00 / 0.05 / 5.00 | none, low, medium, high, xhigh, max |
| [GPT-6.1 Sol](https://developers.openai.com/api/docs/models/gpt-6.1-sol) | 2.00 / 0.10 / 10.00 | low, medium, high, xhigh, max |

Skill, Agent, and Help defaults are GPT-6 Luna. Trellis's default
reasoning effort is none; Agent reasoning mode selects high when no explicit
Agent model configuration is saved. GPT-6.1 Sol has no none level, so the
default, Agent fast mode, and model switches that would select none use low. These defaults are product choices rather
than claims about provider defaults. No model names inferred from the meeting
transcript are used. A future model addition needs verified capabilities/pricing
and adapter coverage before it appears in the selector.

All offered models support streaming, function calling, structured outputs,
128,000 output tokens, and a 1,050,000-token context window. The adapter uses the
Responses API, explicit reasoning effort, and the configured output-token limit.
Temperature is retained for authoring round trips but deliberately omitted from
these reasoning requests; provider-controlled defaults are not frozen by Trellis.
Unsupported models, providers, efforts, and token limits are rejected.

Retired models are remapped rather than rejected, so saved drafts, compiled
manifests, and published releases that still name them keep running:
GPT-5.6 Luna and GPT-5.4 run on GPT-6 Luna, GPT-5.6 Terra on GPT-6.1 Terra, and
GPT-5.6 Sol on GPT-6.1 Sol. Stored rows and release snapshots are not rewritten;
the remap happens wherever model settings are read or executed.

For inputs over 272,000 tokens, registry cost estimates apply twice the input
rate and 1.5 times the output rate. These are standard text estimates; tool fees,
cache writes, regional processing, and service-tier adjustments are not included.
Recheck rates before changing the registry's verification date. Pricing
changes do not change previously captured release model settings.

`tests/e2e/specs/execution/model-registry.spec.ts` exercises every offered model
and reasoning setting through the installed SDK with an in-memory transport,
including actual serialized Responses requests. It makes no paid provider calls.
Account-specific model availability and live provider responses are not claimed
by these tests. GitHub Actions owns execution of this repository's test suite.

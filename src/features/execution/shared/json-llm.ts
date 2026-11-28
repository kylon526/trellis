import type { BaseCallbackConfig } from "@langchain/core/callbacks/manager";
import type { BaseLanguageModelInput } from "@langchain/core/language_models/base";
import type { BaseMessage } from "@langchain/core/messages";
import { z } from "zod";

export function getMessageText(content: unknown): string {
  if (typeof content === "string") return content;

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          return String(part.text || "");
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }

  return "";
}

function unwrapCodeFence(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function extractJsonCandidate(text: string): string {
  const cleaned = unwrapCodeFence(text);
  try {
    JSON.parse(cleaned);
    return cleaned;
  } catch {}

  const objectStart = cleaned.indexOf("{");
  const objectEnd = cleaned.lastIndexOf("}");
  if (objectStart >= 0 && objectEnd > objectStart) {
    return cleaned.slice(objectStart, objectEnd + 1);
  }

  const arrayStart = cleaned.indexOf("[");
  const arrayEnd = cleaned.lastIndexOf("]");
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    return cleaned.slice(arrayStart, arrayEnd + 1);
  }

  return cleaned;
}

export function parseJsonResponse<T>(content: unknown, schema: z.ZodType<T>): T {
  const text = getMessageText(content);
  if (!text.trim()) {
    throw new Error("LLM returned an empty response.");
  }

  const candidate = extractJsonCandidate(text);
  const parsed = JSON.parse(candidate) as unknown;
  return schema.parse(parsed);
}

export async function invokeJsonResponse<T>(
  llm: {
    invoke: (
      input: BaseLanguageModelInput,
      options?: BaseCallbackConfig
    ) => Promise<BaseMessage>;
  },
  prompt: string,
  schema: z.ZodType<T>,
  callbacks?: BaseCallbackConfig["callbacks"]
) {
  const response = await llm.invoke(
    prompt,
    callbacks ? { callbacks } : undefined
  );

  return parseJsonResponse(response.content, schema);
}

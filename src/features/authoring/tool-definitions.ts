import type { BranchTemplateSegment, ToolDefinition, ToolNodeData } from "./manifest-types";

export function copyToolDefinition(tool: ToolDefinition): ToolDefinition {
  return structuredClone({
    name: tool.name,
    description: tool.description,
    prompt_template: tool.prompt_template,
    input_schema: tool.input_schema,
    output_schema: tool.output_schema,
  });
}

export function getNodeToolDefinition(node: { data: Record<string, unknown> }): ToolDefinition | undefined {
  return (node.data as ToolNodeData).tool;
}

/** Placeholder pin that creates a Tool input from the connected value. */
export const TOOL_ADD_INPUT_ID = "__tool_add_input__";

const appendPromptText = (segments: BranchTemplateSegment[], value: string) => {
  const previous = segments.at(-1);
  if (previous?.type === "text") previous.value += value;
  else segments.push({ type: "text", value });
};

/**
 * Splits a LangChain f-string prompt into text and input references. `{name}`
 * references an input by key; `{{` and `}}` are literal braces.
 */
export function parseToolPrompt(template: string): BranchTemplateSegment[] {
  const segments: BranchTemplateSegment[] = [];
  const token = /\{\{|\}\}|\{(\w+)\}/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = token.exec(template)) !== null) {
    if (match.index > cursor) appendPromptText(segments, template.slice(cursor, match.index));
    if (match[1]) segments.push({ type: "input", inputId: match[1] });
    else appendPromptText(segments, match[0][0]);
    cursor = match.index + match[0].length;
  }
  if (cursor < template.length) appendPromptText(segments, template.slice(cursor));
  return segments;
}

export function serializeToolPrompt(segments: BranchTemplateSegment[]): string {
  return segments.map(segment => segment.type === "input"
    ? `{${segment.inputId}}`
    : segment.value.replace(/[{}]/g, brace => brace + brace)).join("");
}

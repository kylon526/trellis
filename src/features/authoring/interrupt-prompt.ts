import type { BranchTemplateSegment, InterruptNodeData } from "./manifest-types";

/** The prompt an Interrupt shows, as editable segments. A legacy free-text request becomes one text segment. */
export function getInterruptPromptSegments(
  data: Pick<InterruptNodeData, "prompt" | "custom_instructions">
): BranchTemplateSegment[] {
  if (Array.isArray(data.prompt)) return data.prompt;
  const legacy = typeof data.custom_instructions === "string" ? data.custom_instructions.trim() : "";
  return legacy ? [{ type: "text", value: legacy }] : [];
}

const promptValueText = (value: unknown) => {
  if (value === undefined || value === null) return "(none)";
  return typeof value === "string" ? value : JSON.stringify(value);
};

export const defaultInterruptPrompt = (label: string) => `Provide input for "${label}" to continue.`;

/**
 * Renders the Interrupt prompt from its template. `values` are keyed by input ID.
 * Strings are inserted as written and other values as JSON. No model is involved.
 */
export function renderInterruptPrompt(
  data: Pick<InterruptNodeData, "label" | "inputs" | "prompt" | "custom_instructions">,
  values: Record<string, unknown>
) {
  const inputIds = new Set((data.inputs ?? []).map(input => input.id));
  const text = getInterruptPromptSegments(data).map(segment => {
    if (segment.type === "text") return segment.value;
    return inputIds.has(segment.inputId) ? promptValueText(values[segment.inputId]) : "";
  }).join("").trim();
  return text || defaultInterruptPrompt(data.label);
}

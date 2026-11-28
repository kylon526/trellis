"use client";

import { useMemo } from "react";
import type { BranchInputDefinition, BranchInputType, ToolDefinition } from "@/src/features/authoring";
import { parseToolPrompt, schemaTypeLabel, serializeToolPrompt } from "@/src/features/authoring";
import { BranchTemplateEditor } from "./BranchTemplateEditor";

const missingToolInputLabel = (inputId: string) => `Missing: ${inputId}`;

export function ToolDefinitionEditor({ tool, onChange, readOnly }: {
  tool: ToolDefinition; onChange: (tool: ToolDefinition) => void; readOnly: boolean;
}) {
  // Tool inputs are keyed by name, so the key doubles as the pill's input ID.
  const inputs = useMemo<BranchInputDefinition[]>(() =>
    Object.entries(tool.input_schema ?? {}).map(([key, value]) => ({
      id: key, name: key, type: schemaTypeLabel(value) as BranchInputType,
    })), [tool.input_schema]);
  const prompt = useMemo(() => parseToolPrompt(tool.prompt_template), [tool.prompt_template]);
  return <div className="space-y-2 border-t border-slate-100 pt-4">
    <BranchTemplateEditor label="Tool Prompt (Optional)" value={prompt} inputs={inputs} readOnly={readOnly}
      placeholder="Describe what this Tool should do with its inputs..."
      missingInputLabel={missingToolInputLabel}
      onChange={segments => onChange({ ...tool, prompt_template: serializeToolPrompt(segments) })} />
  </div>;
}

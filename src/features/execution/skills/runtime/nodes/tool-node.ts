import { getFrozenModelSettings } from "@/src/features/execution/shared/frozen-model";
import { getModelSettings } from "@/src/features/execution/shared/openai-execution-model";
import { generateStructuredOutput } from "@/src/features/execution/shared/openai-responses";
import { mapSchemaToZod } from "@/src/features/execution/shared/schema-mapper";
import {
  createDefaultModelConfig,
  type NodeInputMapping,
  type ToolManifestNode,
} from "@/src/features/authoring";
import {
  completeExecutionScope,
  spawnExecutionScope,
} from "@/src/infrastructure/persistence/execution-lineage";
import { NodeContext, GraphState } from "../types";
import { resolveNodeInputMapping } from "../input-mapping";
import { parsePromptTemplate, renderPromptTemplate } from "../prompt-template";

/**
 * Creates a Tool Node for the Skill graph.
 * This node runs one model call through the direct OpenAI Responses adapter.
 * It maps the global graph state into the tool's input schema, renders the
 * tool's prompt template, requires output matching the tool's output schema,
 * and maps that structured output back into the global state.
 *
 * @param node - The manifest definition for this tool node.
 * @param context - Shared execution context (manifest, reporter, lineage, etc.).
 * @returns An asynchronous Skill graph node function.
 */
export function createToolNode(node: ToolManifestNode, context: NodeContext) {
  const { manifest, reporter, edges, getLabel, globalPersona } = context;
  const toolId = node.id;
  const tool = manifest.resolved_skills[toolId];
  if (!tool) throw new Error(`Tool definition for node '${node.id}' is missing from the manifest.`);
  // Releases use their captured adapter. Working drafts use the Tool's model,
  // or the Skill's model when the Tool inherits it. Stored compiled manifests
  // may predate the current model registry.
  const settings = context.frozenManifest
    ? getFrozenModelSettings(context.frozenManifest.effective_models.tools[toolId])
    : getModelSettings(createDefaultModelConfig(tool.model ?? manifest.engine.model));

  // 1. Hoist static configuration outside the execution cycle.
  const nodeLabel = getLabel(node.id);
  const inMap = (node.data.input_mapping || {}) as NodeInputMapping;
  const outMap = (node.data.output_mapping || {}) as Record<string, string>;
  const inputSchemaKeys = Object.keys(tool.input_schema);
  const prompt = parsePromptTemplate(tool.prompt_template + manifest.engine_prompts.skill_system_wrapper);
  const outputSchema = mapSchemaToZod(tool.output_schema);
  const schemaName = tool.name.replace(/[^a-zA-Z0-9_-]/g, "_") || "tool_execution";

  return async (state: GraphState): Promise<GraphState> => {
    if (state.__error__) return {};

    const executionLineage = context.executionLineage;
    const scope = executionLineage
      ? await spawnExecutionScope(executionLineage, {
          scopeType: "tool_run",
          entityType: "tool",
          entityId: toolId,
          displayName: nodeLabel,
          metadataJson: {
            nodeId: node.id,
            toolId,
            toolName: tool.name || toolId,
          },
        })
      : null;
    let completionStatus: "completed" | "interrupted" | "failed" = "completed";
    try {
      reporter?.onNodeStart?.(nodeLabel, settings.modelName);

      // 2. Input mapping
      const localInputs: GraphState = {};
      for (const localKey of inputSchemaKeys) {
        const resolvedInput = resolveNodeInputMapping(inMap[localKey], state);
        if (resolvedInput.found) {
          localInputs[localKey] = resolvedInput.value;
        }
      }

      // 3. Prompt rendering
      const formatted = renderPromptTemplate(prompt, {
        ...localInputs,
        __persona__: globalPersona,
        __inputsString__: JSON.stringify(localInputs, null, 2),
      });

      // 4. Model call. A failure is recorded on run state rather than thrown.
      const stateUpdates: GraphState = {};
      let usedModel = settings.modelName;
      const outputData = await generateStructuredOutput({
        settings,
        prompt: formatted,
        schema: outputSchema,
        schemaName,
        operation: `Tool ${tool.name}`,
        lineage: scope ?? undefined,
      }).then(result => {
        usedModel = result.model;
        return result.output;
      }).catch((err) => {
        const errorMessage = err instanceof Error ? err.message : String(err);
        console.error(`Tool execution failed for node ${node.id}:`, errorMessage);
        stateUpdates["__error__"] = `Tool ${tool.name} failed execution: ${errorMessage}`;
        return null;
      });

      // 5. Output mapping (only after a successful call)
      if (outputData) {
        for (const localKey of Object.keys(outputData)) {
          const globalKey = outMap[localKey] || localKey;
          stateUpdates[globalKey] = outputData[localKey as keyof typeof outputData];
        }
      } else {
        completionStatus = "failed";
      }

      // 6. Finalize
      reporter?.onNodeEnd?.(
        nodeLabel,
        stateUpdates,
        undefined,
        {
          ...state,
          ...stateUpdates,
        },
        usedModel
      );

      const outgoingEdges = edges.filter((e) => e.source === node.id);
      if (outgoingEdges.length === 1) {
        reporter?.onEdgeTraversal?.(
          nodeLabel,
          getLabel(outgoingEdges[0].target)
        );
      }

      return stateUpdates;
    } catch (error) {
      completionStatus = "failed";
      throw error;
    } finally {
      if (scope) {
        await completeExecutionScope(scope.scopeId, completionStatus);
      }
    }
  };
}

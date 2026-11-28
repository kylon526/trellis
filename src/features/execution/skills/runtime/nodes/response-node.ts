import type { FileExportFormat, ResponseManifestNode } from "@/src/features/authoring";
import { NodeContext, GraphState } from "../types";
import { resolveNodeInputMapping } from "../input-mapping";

/**
 * Creates a Response Node for the Skill graph.
 * This node is the final terminal in the graph. It returns exactly the values
 * connected to its inputs, plus a download URL for each connected file export.
 * No model is called: authors who want formatted output add a Tool step first.
 *
 * @param node - The manifest definition for the response node.
 * @param context - Shared execution context (manifest, reporter, file exports, etc.).
 * @returns An asynchronous Skill graph node function.
 */
export function createResponseNode(
  node: ResponseManifestNode,
  context: NodeContext
) {
  const { manifest, reporter, getLabel, fileExportHandler } = context;
  const nodeLabel = getLabel(node.id);
  const inputs = node.data.inputs ?? [];

  return async (state: GraphState): Promise<GraphState> => {
    reporter?.onNodeStart?.(nodeLabel);

    const responsePayload: GraphState = {};

    for (const input of inputs) {
      const binding = node.data.input_mapping?.[input.id];
      const resolved = typeof binding === "string"
        ? { found: state[binding] !== undefined, value: state[binding] }
        : resolveNodeInputMapping(binding, state);
      if (!resolved.found && !input.optional) {
        throw new Error(`Required Response input "${input.name}" was unavailable.`);
      }
      responsePayload[input.name] = resolved.found ? resolved.value : null;
    }

    const fileExports: {
      format: FileExportFormat;
      target_variable: string;
      sourceData: unknown;
    }[] = [];
    for (const input of node.data.file_exports ?? []) {
      const resolved = resolveNodeInputMapping(node.data.input_mapping?.[input.id], state);
      const request = resolved.found ? resolved.value : undefined;
      if (!request || typeof request !== "object" ||
          !("format" in request) || !["pdf", "csv", "txt", "md"].includes(String(request.format)) ||
          !("sourceData" in request)) {
        throw new Error(`Response file export "${input.name}" is unavailable or invalid.`);
      }
      fileExports.push({
        format: request.format as FileExportFormat,
        target_variable: input.name,
        sourceData: request.sourceData,
      });
    }

    if (fileExports.length > 0) {
      reporter?.onNodeStart?.(nodeLabel, "File Exporter Engine");

      if (!fileExportHandler) {
        throw new Error(
          "Response node file exports are configured, but no file export handler was provided."
        );
      }

      for (const exp of fileExports) {
        try {
          if (exp.sourceData === undefined || exp.sourceData === null) continue;
          // Structured PDF sources are laid out by the exporter's deterministic template.
          const fileUrl = await fileExportHandler({
            format: exp.format,
            sourceData: exp.sourceData,
            agentId: manifest.metadata.skill_id || "agent",
          });
          responsePayload[exp.target_variable] = fileUrl;
        } catch (err) {
          console.error(`Failed to generate ${exp.format} export:`, err);
          responsePayload[exp.target_variable] =
            `Error generating file: ${String(err)}`;
        }
      }
    }

    reporter?.onNodeEnd?.(
      nodeLabel,
      { __final_payload__: responsePayload },
      "Returned mapped final response",
      { ...state, __final_payload__: responsePayload }
    );

    return { __final_payload__: responsePayload };
  };
}

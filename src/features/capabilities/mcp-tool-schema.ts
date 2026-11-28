import type { McpJsonSchema, McpToolDefinition } from "./types";

export const getMcpInputSchema = (tool: McpToolDefinition) =>
  tool.inputSchema;

export const getMcpOutputSchema = (tool: McpToolDefinition) =>
  tool.outputSchema;

// Nullability does not affect graph pin types; optionality comes from required.
export const getNonNullableMcpSchema = (
  schema: McpJsonSchema | undefined
): McpJsonSchema | undefined => {
  if (!schema) return schema;
  const variants = schema.anyOf ?? schema.oneOf;
  if (variants) {
    const nonNullVariants = variants.filter((variant) =>
      Array.isArray(variant.type)
        ? !variant.type.every((type) => type === "null")
        : variant.type !== "null"
    );
    if (nonNullVariants.length === 1 && nonNullVariants.length < variants.length) {
      const rest = { ...schema };
      delete rest.anyOf;
      delete rest.oneOf;
      return getNonNullableMcpSchema({ ...rest, ...nonNullVariants[0] });
    }
  }
  if (Array.isArray(schema.type)) {
    const types = schema.type.filter((type) => type !== "null");
    if (types.length) return { ...schema, type: types };
  }
  return schema;
};

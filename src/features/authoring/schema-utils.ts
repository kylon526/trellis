import type {
  StructuredSchemaDefinition,
  StructuredSchemaValue,
} from "./manifest-types";

export const NULLABLE_OBJECT_MARKER = "__trellis_nullable__";

export function markNullableObjectSchema(
  schema: Record<string, unknown>,
  isNullable: boolean
): StructuredSchemaDefinition {
  return isNullable
    ? { [NULLABLE_OBJECT_MARKER]: "true", ...schema }
    : (schema as StructuredSchemaDefinition);
}

export function splitNullableObjectSchema(
  schema: Record<string, unknown>
): {
  schema: StructuredSchemaDefinition;
  isNullable: boolean;
} {
  const { [NULLABLE_OBJECT_MARKER]: nullableFlag, ...rest } = schema;

  return {
    schema: rest as StructuredSchemaDefinition,
    isNullable: nullableFlag === "true",
  };
}

const inferArraySchema = (values: unknown[]): StructuredSchemaValue => {
  const nonNullValues = values.filter((value) => value !== null);
  const firstObject = nonNullValues.find(
    (value) => typeof value === "object" && !Array.isArray(value)
  );
  if (firstObject) {
    return [inferStructuredSchemaDefinition(firstObject) ?? {}];
  }

  const itemTypes = new Set(
    nonNullValues.map((value) => {
      if (Array.isArray(value)) return "array";
      return typeof value;
    })
  );
  const itemType = itemTypes.size === 1 ? [...itemTypes][0] : "unknown";
  return `array<${itemType ?? "unknown"}>`;
};

const inferSchemaValue = (value: unknown): StructuredSchemaValue => {
  if (Array.isArray(value)) return inferArraySchema(value);
  if (value && typeof value === "object") {
    return inferStructuredSchemaDefinition(value) ?? {};
  }
  if (value === null) return "unknown";
  return typeof value;
};

/** Builds the property schema exposed by a concrete JSON object value. */
export function inferStructuredSchemaDefinition(
  value: unknown
): StructuredSchemaDefinition | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, propertyValue]) => [
      key,
      inferSchemaValue(propertyValue),
    ])
  );
}

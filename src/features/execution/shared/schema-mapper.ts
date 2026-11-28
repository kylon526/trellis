import { z } from "zod";
import {
  isStructuredSchemaDefinition,
  NULLABLE_OBJECT_MARKER,
  splitNullableObjectSchema,
  type StructuredSchemaDefinition,
} from "@/src/features/authoring";

function isSchemaArrayDefinition(
  value: unknown
): value is [StructuredSchemaDefinition] {
  return (
    Array.isArray(value) &&
    value.length === 1 &&
    isStructuredSchemaDefinition(value[0])
  );
}

/**
 * Parses a scalar type hint such as `integer`, `string?`, `array<number>`, or `boolean[]`.
 * Shared with the Skill trigger validator so the schema a model is shown matches what is accepted.
 */
export function parseSchemaTypeHint(hint: string) {
  const trimmed = hint.trim();
  const optional = trimmed.endsWith("?");
  const type = trimmed.replace(/\?$/, "").toLowerCase();
  const itemType = type.match(/^array<(.+)>$/)?.[1] ?? type.match(/^(.+)\[\]$/)?.[1];
  return { optional, type, itemType };
}

const PRIMITIVE_SCHEMAS: Record<string, () => z.ZodTypeAny> = {
  string: () => z.string(),
  number: () => z.number(),
  integer: () => z.number().int(),
  boolean: () => z.boolean(),
  object: () => z.record(z.string(), z.unknown()),
  dict: () => z.record(z.string(), z.unknown()),
  any: () => z.json().refine((value) => value !== null),
  unknown: () => z.json().refine((value) => value !== null),
  array: () => z.array(z.unknown()),
};

// Unrecognized hints map to strings.
const primitiveSchema = (type: string) => (PRIMITIVE_SCHEMAS[type] ?? PRIMITIVE_SCHEMAS.string)();

export function mapSchemaValueToZod(typeHint: unknown): z.ZodTypeAny {
  if (isSchemaArrayDefinition(typeHint)) {
    return z.array(mapSchemaToZod(typeHint[0]));
  }

  if (isStructuredSchemaDefinition(typeHint)) {
    const { schema, isNullable } = splitNullableObjectSchema(
      typeHint as Record<string, unknown>
    );

    return isNullable
      ? mapSchemaToZod(schema).nullable()
      : mapSchemaToZod(schema);
  }

  const { optional, type, itemType } = parseSchemaTypeHint(String(typeHint ?? "string"));
  const zType = itemType ? z.array(primitiveSchema(itemType)) : primitiveSchema(type);
  return optional ? zType.nullable() : zType;
}

export function mapSchemaToZod(
  customSchema: Record<string, unknown> = {}
): z.ZodObject<z.ZodRawShape> {
  if (Object.keys(customSchema).length === 0) {
    return z.object({});
  }

  const shape: Record<string, z.ZodTypeAny> = {};

  for (const [key, typeHint] of Object.entries(customSchema)) {
    if (key === NULLABLE_OBJECT_MARKER) continue;
    shape[key] = mapSchemaValueToZod(typeHint);
  }

  return z.object(shape);
}

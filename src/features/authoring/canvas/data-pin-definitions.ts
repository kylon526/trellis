import { getNodeToolDefinition } from "../tool-definitions";
import { getFileExportInputs } from "../utility-values";
import {
  getMcpInputSchema,
  getMcpOutputSchema,
  getNonNullableMcpSchema,
} from "@/src/features/capabilities/mcp-tool-schema";
import type {
  McpJsonSchema,
  McpToolDefinition,
} from "@/src/features/capabilities";
import type {
  ManifestNode,
  NodeInputMappingValue,
  UtilityValueType,
} from "../manifest-types";

export type DataPinField =
  | "input_mapping"
  | "output_mapping"
  | "initialization_mapping";

export type DataPinDirection = "input" | "output";

export type ConstantEditorKind =
  | "string"
  | "number"
  | "integer"
  | "boolean"
  | "object"
  | "json";

export interface DataPinTypeDescriptor {
  label: string;
  optional?: boolean;
  isArray: boolean;
  constantKind: ConstantEditorKind;
  allowedConstantTypes?: string[];
}

export interface DataPinDefinition {
  key: string;
  field: DataPinField;
  direction: DataPinDirection;
  /** Undefined means the pin exists but its dynamic schema is not loaded. */
  descriptor?: DataPinTypeDescriptor;
  value?: NodeInputMappingValue;
  readOnly?: boolean;
}

export interface DataPinDefinitionContext {
  mcpTools?: Record<string, readonly McpToolDefinition[]>;
}

export const UNKNOWN_DATA_PIN_TYPE: DataPinTypeDescriptor = {
  label: "unknown",
  isArray: false,
  constantKind: "json",
};

export const dataPinId = (field: DataPinField, key: string) =>
  `data:${field}:${encodeURIComponent(key)}`;

export const isDataPin = (handle: string | null | undefined) =>
  Boolean(handle?.startsWith("data:"));

export function parseDataPin(
  handle: string | null | undefined
): { field: DataPinField; key: string } | null {
  if (!handle) return null;
  const [prefix, field, key, extra] = handle.split(":");
  if (
    prefix !== "data" ||
    ![
      "input_mapping",
      "output_mapping",
      "initialization_mapping",
    ].includes(field) ||
    key === undefined ||
    extra !== undefined
  ) {
    return null;
  }
  try {
    return { field: field as DataPinField, key: decodeURIComponent(key) };
  } catch {
    return null;
  }
}

const normalizeTypeName = (value: string) =>
  value.trim().toLowerCase().replace(/\?$/, "");

const getConstantKind = (typeName: string): ConstantEditorKind => {
  const normalized = normalizeTypeName(typeName);
  if (normalized === "number") return "number";
  if (normalized === "integer") return "integer";
  if (normalized === "boolean") return "boolean";
  if (normalized === "object" || normalized === "dict") return "object";
  if (normalized === "string") return "string";
  return "json";
};

export const getToolInputTypeDescriptor = (
  schemaValue: unknown
): DataPinTypeDescriptor => {
  if (Array.isArray(schemaValue)) {
    return {
      label: "array<object>",
      isArray: true,
      constantKind: "object",
    };
  }

  if (typeof schemaValue === "object" && schemaValue !== null) {
    return { label: "object", isArray: false, constantKind: "object" };
  }

  const optional =
    typeof schemaValue === "string" && schemaValue.trim().endsWith("?");
  const label = normalizeTypeName(String(schemaValue ?? "unknown"));
  const genericArrayMatch = label.match(/^array<(.+)>$/);
  const suffixArrayMatch = label.match(/^(.+)\[\]$/);
  const itemType = genericArrayMatch?.[1] || suffixArrayMatch?.[1];

  return itemType
    ? {
        label,
        optional,
        isArray: true,
        constantKind: getConstantKind(itemType),
      }
    : {
        label,
        optional,
        isArray: false,
        constantKind: getConstantKind(label),
      };
};

const getMcpTypeNames = (schema: McpJsonSchema | undefined) => {
  const rawType = schema?.type;
  if (Array.isArray(rawType)) {
    return [...new Set(rawType.map(normalizeTypeName))];
  }
  return [rawType || (schema?.properties ? "object" : "unknown")];
};

const getMcpConstantDescriptor = (schema: McpJsonSchema | undefined) => {
  const typeNames = getMcpTypeNames(getNonNullableMcpSchema(schema));
  return {
    label: typeNames.join(" | "),
    constantKind:
      typeNames.length === 1
        ? getConstantKind(typeNames[0])
        : ("json" as const),
    allowedConstantTypes: typeNames,
  };
};

export const getMcpInputTypeDescriptor = (
  schema: McpJsonSchema | undefined
): DataPinTypeDescriptor => {
  schema = getNonNullableMcpSchema(schema);
  const descriptor = getMcpConstantDescriptor(schema);
  if (descriptor.label !== "array") {
    return {
      label: descriptor.label,
      isArray: false,
      constantKind: descriptor.constantKind,
      allowedConstantTypes: descriptor.allowedConstantTypes,
    };
  }

  const itemSchema = Array.isArray(schema?.items)
    ? schema.items[0]
    : schema?.items;
  const itemDescriptor = getMcpConstantDescriptor(itemSchema);
  return {
    label: `array<${itemDescriptor.label}>`,
    isArray: true,
    constantKind: itemDescriptor.constantKind,
    allowedConstantTypes: itemDescriptor.allowedConstantTypes,
  };
};

export const getUtilityValueTypeDescriptor = (
  type: UtilityValueType,
  isArray = false
): DataPinTypeDescriptor => {
  const descriptor = getToolInputTypeDescriptor(type);
  return isArray
    ? {
        ...descriptor,
        label: `array<${descriptor.label}>`,
        isArray: true,
      }
    : descriptor;
};

const hasOwn = (object: object | undefined, key: string) =>
  Boolean(object && Object.prototype.hasOwnProperty.call(object, key));

const hasConnectedBuildArrayInput = (
  node: Extract<ManifestNode, { type: "build_array" }>
) => (node.data.items ?? []).some(item => {
  const binding = node.data.input_mapping?.[item.id];
  return typeof binding === "string" ? binding.length > 0 : Array.isArray(binding) && binding.length > 0;
});

const definition = (
  field: DataPinField,
  key: string,
  direction: DataPinDirection,
  descriptor: DataPinTypeDescriptor | undefined,
  value?: NodeInputMappingValue,
  readOnly?: boolean
): DataPinDefinition => ({
  field,
  key,
  direction,
  descriptor,
  value,
  ...(readOnly ? { readOnly } : {}),
});

/**
 * Resolves a pin against its current schema. `null` means the schema is loaded
 * and the pin is invalid; `undefined` means its external definition is pending.
 */
export function resolveDataPinDefinition(
  node: ManifestNode,
  pin: { field: DataPinField; key: string },
  context: DataPinDefinitionContext = {}
): DataPinDefinition | null | undefined {
  const mapping = node.data[pin.field] as
    | Record<string, NodeInputMappingValue>
    | undefined;
  const value = mapping?.[pin.key];

  if (node.type === "trigger") {
    if (
      pin.field !== "initialization_mapping" ||
      !hasOwn(node.data.expected_payload, pin.key)
    ) {
      return null;
    }
    return definition(
      pin.field,
      pin.key,
      "output",
      getToolInputTypeDescriptor(node.data.expected_payload?.[pin.key]),
      value ?? pin.key
    );
  }

  if (node.type === "response") {
    if (pin.field === "input_mapping") {
      if (node.data.file_exports?.some(input => input.id === pin.key)) {
        return definition(pin.field, pin.key, "input", getToolInputTypeDescriptor("file_export"), value);
      }
      const input = node.data.inputs?.find(candidate => candidate.id === pin.key);
      return input
        ? definition(pin.field, pin.key, "input", getToolInputTypeDescriptor(
            `${input.type}${input.optional ? "?" : ""}`
          ), value)
        : null;
    }
    return null;
  }

  if (node.type === "tool") {
    if (pin.field !== "input_mapping" && pin.field !== "output_mapping") {
      return null;
    }
    const tool = getNodeToolDefinition(node);
    if (!tool) return null;
    const schema =
      pin.field === "input_mapping" ? tool.input_schema : tool.output_schema;
    if (!hasOwn(schema, pin.key)) return null;
    return definition(
      pin.field,
      pin.key,
      pin.field === "input_mapping" ? "input" : "output",
      getToolInputTypeDescriptor(schema[pin.key]),
      value
    );
  }

  if (node.type === "mcp_node") {
    if (pin.field === "output_mapping") {
      if (pin.key !== "mcp_response") return null;
      const serverId = String(node.data.serverId);
      const hasLoadedServerTools = Boolean(
        context.mcpTools && serverId in context.mcpTools
      );
      const serverTools = context.mcpTools?.[serverId];
      const tool = serverTools?.find(
        (candidate) => candidate.name === node.data.toolName
      );
      if (hasLoadedServerTools && !tool) return null;
      return definition(
        pin.field,
        pin.key,
        "output",
        tool
          ? getMcpInputTypeDescriptor(getMcpOutputSchema(tool))
          : undefined,
        value
      );
    }
    if (pin.field !== "input_mapping") return null;
    const serverId = String(node.data.serverId);
    if (!context.mcpTools || !(serverId in context.mcpTools)) {
      return definition(pin.field, pin.key, "input", undefined, value);
    }
    const tool = context.mcpTools[serverId]?.find(
      (candidate) => candidate.name === node.data.toolName
    );
    if (!tool) return null;
    const schema = getMcpInputSchema(tool)?.properties ?? {};
    if (!hasOwn(schema, pin.key)) return null;
    const descriptor = getMcpInputTypeDescriptor(schema[pin.key]);
    const required = getMcpInputSchema(tool)?.required;
    return definition(
      pin.field,
      pin.key,
      "input",
      {
        ...descriptor,
        optional: !Array.isArray(required) || !required.includes(pin.key),
      },
      value
    );
  }

  if (node.type === "interrupt") {
    if (pin.field === "input_mapping") {
      const input = node.data.inputs?.find(candidate => candidate.id === pin.key);
      return input
        ? definition(
            pin.field,
            pin.key,
            "input",
            getToolInputTypeDescriptor(`${input.type}${input.optional ? "?" : ""}`),
            value
          )
        : null;
    }
    return pin.field === "output_mapping" && pin.key === "human_input"
      ? definition(
          pin.field,
          pin.key,
          "output",
          getToolInputTypeDescriptor("string"),
          value,
          true
        )
      : null;
  }

  if (node.type === "branch") {
    if (pin.field !== "input_mapping") return null;
    const input = node.data.inputs?.find(candidate => candidate.id === pin.key);
    return input
      ? definition(
          pin.field,
          pin.key,
          "input",
          getToolInputTypeDescriptor(
            `${input.type}${input.optional ? "?" : ""}`
          ),
          value
        )
      : null;
  }

  if (node.type === "split_object") {
    if (pin.field === "input_mapping" && pin.key === "object") {
      return definition(
        pin.field,
        pin.key,
        "input",
        getToolInputTypeDescriptor("object"),
        value
      );
    }
    return pin.field === "output_mapping" &&
      hasOwn(node.data.properties, pin.key)
      ? definition(
          pin.field,
          pin.key,
          "output",
          getToolInputTypeDescriptor(node.data.properties?.[pin.key]),
          value
        )
      : null;
  }

  if (node.type === "pack_object") {
    if (pin.field === "output_mapping" && pin.key === "object") {
      return definition(
        pin.field,
        pin.key,
        "output",
        getToolInputTypeDescriptor("object"),
        value
      );
    }
    if (pin.field !== "input_mapping") return null;
    const input = node.data.inputs?.find(candidate => candidate.id === pin.key);
    return input
      ? definition(
          pin.field,
          pin.key,
          "input",
          getToolInputTypeDescriptor(input.type),
          value
        )
      : null;
  }

  if (node.type === "file_export") {
    if (pin.field === "input_mapping") {
      const input = getFileExportInputs(node.data).find(input => input.id === pin.key);
      return input ? definition(pin.field, pin.key, "input", {
        ...getToolInputTypeDescriptor(input.type === "unknown" ? "any" : input.type),
      }, value) : null;
    }
    return pin.field === "output_mapping" && pin.key === "file"
      ? definition(pin.field, pin.key, "output", getToolInputTypeDescriptor("file_export"), value)
      : null;
  }

  if (node.type === "constant_value") {
    return pin.field === "output_mapping" && pin.key === "value"
      ? definition(
          pin.field,
          pin.key,
          "output",
          getUtilityValueTypeDescriptor(node.data.value_type ?? "string"),
          value
        )
      : null;
  }

  if (pin.field === "output_mapping" && pin.key === "value") {
    return hasConnectedBuildArrayInput(node)
      ? definition(
          pin.field,
          pin.key,
          "output",
          getToolInputTypeDescriptor(`array<${node.data.item_type ?? "unknown"}>`),
          value
        )
      : null;
  }
  const item = node.data.items?.find((candidate) => candidate.id === pin.key);
  return pin.field === "input_mapping" && item
    ? definition(
        pin.field,
        pin.key,
        "input",
        getToolInputTypeDescriptor(node.data.item_type ?? "unknown"),
        value
      )
    : null;
}

/** Pin identity validation used before external schemas are available. */
export function hasPersistedDataPin(
  node: ManifestNode,
  pin: { field: DataPinField; key: string },
  direction: DataPinDirection
) {
  if (direction === "output") {
    if (node.type === "response") return false;
    if (node.type === "build_array") {
      return Boolean(
        hasConnectedBuildArrayInput(node) &&
        pin.field === "output_mapping" &&
        pin.key === "value" &&
        hasOwn(node.data.output_mapping, pin.key)
      );
    }
    if (node.type === "trigger") {
      return (
        pin.field === "initialization_mapping" &&
        (hasOwn(node.data.expected_payload, pin.key) ||
          hasOwn(node.data.initialization_mapping, pin.key))
      );
    }
    return (
      pin.field === "output_mapping" &&
      hasOwn(
        (node.data as { output_mapping?: Record<string, unknown> }).output_mapping,
        pin.key
      )
    );
  }

  if (pin.field !== "input_mapping") return false;
  if (node.type === "branch" || node.type === "response" || node.type === "interrupt") {
    return Boolean(node.data.inputs?.some(input => input.id === pin.key) ||
      (node.type === "response" && node.data.file_exports?.some(input => input.id === pin.key)));
  }
  if (node.type === "file_export") return getFileExportInputs(node.data).some(input => input.id === pin.key);
  if (node.type === "pack_object") {
    return Boolean(node.data.inputs?.some(input => input.id === pin.key));
  }
  if (node.type === "split_object") return pin.key === "object";
  if (node.type === "build_array") {
    return Boolean(node.data.items?.some((item) => item.id === pin.key));
  }
  return (
    (node.type === "tool" || node.type === "mcp_node") &&
    hasOwn(node.data.input_mapping, pin.key)
  );
}

/** Enumerates the current pins once so rendering and validation share the same matrix. */
export function getNodeDataPinDefinitions(
  node: ManifestNode,
  context: DataPinDefinitionContext = {}
) {
  const candidates: Array<{ field: DataPinField; key: string }> = [];
  const addKeys = (field: DataPinField, keys: Iterable<string>) => {
    for (const key of keys) candidates.push({ field, key });
  };

  if (node.type === "trigger") {
    addKeys("initialization_mapping", Object.keys(node.data.expected_payload ?? {}));
  } else if (node.type === "response") {
    addKeys("input_mapping", (node.data.file_exports ?? []).map(input => input.id));
    addKeys("input_mapping", (node.data.inputs ?? []).map(input => input.id));
  } else if (node.type === "tool") {
    const tool = getNodeToolDefinition(node);
    if (tool) {
      addKeys("input_mapping", Object.keys(tool.input_schema ?? {}));
      addKeys("output_mapping", Object.keys(tool.output_schema ?? {}));
    } else {
      addKeys("output_mapping", Object.keys(node.data.output_mapping ?? {}));
    }
  } else if (node.type === "mcp_node") {
    const tool = context.mcpTools?.[String(node.data.serverId)]?.find(
      (candidate) => candidate.name === node.data.toolName
    );
    if (tool) {
      addKeys(
        "input_mapping",
        Object.keys(getMcpInputSchema(tool)?.properties ?? {})
      );
    }
    candidates.push({ field: "output_mapping", key: "mcp_response" });
  } else if (node.type === "interrupt") {
    addKeys("input_mapping", (node.data.inputs ?? []).map(input => input.id));
    candidates.push({ field: "output_mapping", key: "human_input" });
  } else if (node.type === "branch") {
    addKeys("input_mapping", (node.data.inputs ?? []).map(input => input.id));
  } else if (node.type === "split_object") {
    candidates.push({ field: "input_mapping", key: "object" });
    addKeys("output_mapping", Object.keys(node.data.properties ?? {}));
  } else if (node.type === "pack_object") {
    addKeys("input_mapping", (node.data.inputs ?? []).map(input => input.id));
    candidates.push({ field: "output_mapping", key: "object" });
  } else if (node.type === "file_export") {
    addKeys("input_mapping", getFileExportInputs(node.data).map(input => input.id));
    candidates.push({ field: "output_mapping", key: "file" });
  } else if (node.type === "constant_value") {
    candidates.push({ field: "output_mapping", key: "value" });
  } else {
    addKeys(
      "input_mapping",
      (node.data.items ?? []).map((item) => item.id)
    );
    if (hasConnectedBuildArrayInput(node)) {
      candidates.push({ field: "output_mapping", key: "value" });
    }
  }

  return candidates.flatMap((pin) => {
    const resolved = resolveDataPinDefinition(node, pin, context);
    if (resolved === null) return [];
    if (resolved) return [resolved];
    const mapping = node.data[pin.field] as
      | Record<string, NodeInputMappingValue>
      | undefined;
    return [
      definition(
        pin.field,
        pin.key,
        pin.field === "input_mapping"
          ? "input"
          : "output",
        undefined,
        mapping?.[pin.key]
      ),
    ];
  });
}

export const dataTypeColor = (label: string) => {
  if (label === "file_export") return "#eab308";
  return label === "any"
    ? "#64748b"
    : label.includes("string")
      ? "#d946ef"
      : label.includes("bool")
        ? "#ef4444"
        : /number|integer/.test(label)
          ? "#10b981"
          : "#0ea5e9";
};

export function compatibleDataTypes(
  source: { label: string; isArray: boolean },
  target: { label: string; isArray: boolean }
) {
  if (source.label === "file_export" || target.label === "file_export") return source.label === target.label;
  if (
    ["unknown", "any"].includes(source.label) ||
    ["unknown", "any"].includes(target.label)
  ) {
    return true;
  }
  const sourceLabel = source.label.replace(/^(.+)\[\]$/, "array<$1>");
  const targetLabel = target.label.replace(/^(.+)\[\]$/, "array<$1>");
  const sourceType = source.isArray ? sourceLabel.replace(/^array<(.+)>$/, "$1") : sourceLabel;
  const targetType = target.isArray ? targetLabel.replace(/^array<(.+)>$/, "$1") : targetLabel;
  return (
    source.isArray === target.isArray &&
    (sourceLabel === targetLabel ||
      (["number", "integer"].includes(sourceType) &&
        ["number", "integer"].includes(targetType)))
  );
}

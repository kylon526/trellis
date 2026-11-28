import { isNodeInputConstantBinding } from "../input-mapping";
import { getFileExportInputs, RESPONSE_ADD_FILE_EXPORT_ID } from "../utility-values";
import { objectSplitOutputKey } from "../object-split";
import type { CanvasDataConnection, ManifestNode, NodeInputMapping, StructuredSchemaDefinition } from "../manifest-types";
import type { GraphSnapshot } from "./graph-editing";
import { getUtilityNodeOutputLabel } from "./node-label-drafts";
import {
  compatibleDataTypes,
  dataPinId,
  dataTypeColor,
  hasPersistedDataPin,
  isDataPin,
  parseDataPin,
  type DataPinField,
} from "./data-pin-definitions";

export {
  compatibleDataTypes,
  dataPinId,
  dataTypeColor,
  isDataPin,
  parseDataPin,
};
export type { DataPinField };
export const isDataWire = (id: string) => id.startsWith("data-link:");

function mappingValue(node: ManifestNode | undefined, handle: string) {
  const pin = parseDataPin(handle);
  if (!node || !pin) return undefined;
  const mapping = node.data[pin.field] as Record<string, unknown> | undefined;
  return mapping?.[pin.key] ?? (node.type === "trigger" && pin.field === "initialization_mapping" ? pin.key : undefined);
}

export function dataConnectionPath(graph: GraphSnapshot, wire: CanvasDataConnection) {
  const value = mappingValue(graph.nodes.find(node => node.id === wire.source), wire.sourceHandle);
  return typeof value === "string" ? value : undefined;
}

const formatConnectedObjectName = (value: string) =>
  value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\b\w/g, character => character.toUpperCase());

/** Returns the friendly object name represented by a data connection's source. */
export function dataConnectionSourceName(
  graph: GraphSnapshot,
  wire: CanvasDataConnection,
) {
  const source = graph.nodes.find(node => node.id === wire.source);
  const sourcePin = parseDataPin(wire.sourceHandle);
  if (!source || !sourcePin) return undefined;
  const usesGenericOutputName =
    source.type === "constant_value" ||
    (source.type === "mcp_node" && sourcePin.key === "mcp_response");
  const name = formatConnectedObjectName(
    usesGenericOutputName ? source.data.label : sourcePin.key
  );
  return name || undefined;
}

/** Keep Response and Export File fields qualified by their source object. */
function renameObjectConsumerInputs(graph: GraphSnapshot): GraphSnapshot {
  const wires = activeDataConnections(graph);
  const nodesById = new Map(graph.nodes.map(node => [node.id, node]));
  const names = new Map<string, Map<string, string>>();
  for (const wire of wires) {
    const source = nodesById.get(wire.source);
    const target = nodesById.get(wire.target);
    const sourcePin = parseDataPin(wire.sourceHandle);
    const targetPin = parseDataPin(wire.targetHandle);
    if (source?.type !== "split_object" || (target?.type !== "response" && target?.type !== "file_export") ||
        sourcePin?.field !== "output_mapping" || targetPin?.field !== "input_mapping") continue;
    const objectWire = wires.find(candidate => candidate.target === source.id &&
      candidate.targetHandle === dataPinId("input_mapping", "object"));
    const objectSource = objectWire ? nodesById.get(objectWire.source) : undefined;
    const objectPin = objectWire ? parseDataPin(objectWire.sourceHandle) : undefined;
    const objectName = objectSource && objectPin
      ? getUtilityNodeOutputLabel(objectSource.type, objectSource.data.label) ??
        (objectSource.type === "mcp_node" ? objectSource.data.label : objectPin.key)
      : source.data.label.replace(/^Unpack\s+/i, "");
    const name = `${objectName}_${sourcePin.key}`
      .replace(/[^a-zA-Z0-9_]+/g, "_")
      .replace(/^_+|_+$/g, "");
    const inputNames = names.get(target.id) ?? new Map<string, string>();
    inputNames.set(targetPin.key, name);
    names.set(target.id, inputNames);
  }

  let changed = false;
  const nodes = graph.nodes.map(node => {
    const inputNames = names.get(node.id);
    if ((node.type !== "response" && node.type !== "file_export") || !inputNames) return node;
    const usedNames = new Set([
      ...(node.data.inputs ?? []).filter(input => !inputNames.has(input.id)).map(input => input.name),
    ]);
    let nodeChanged = false;
    const inputs = (node.data.inputs ?? []).map(input => {
      const requestedName = inputNames.get(input.id);
      if (!requestedName) return input;
      let name = requestedName;
      for (let suffix = 2; usedNames.has(name); suffix += 1) name = `${requestedName}_${suffix}`;
      usedNames.add(name);
      if (name === input.name) return input;
      nodeChanged = true;
      return { ...input, name };
    });
    if (!nodeChanged) return node;
    changed = true;
    return { ...node, data: { ...node.data, inputs } };
  });
  return changed ? { ...graph, nodes } : graph;
}

/** File export labels are response keys and remain unique alongside ordinary inputs. */
export function renameResponseFileExports(graph: GraphSnapshot): GraphSnapshot {
  const wires = activeDataConnections(graph);
  let changed = false;
  const nodes = graph.nodes.map(node => {
    if (node.type !== "response" || !node.data.file_exports?.length) return node;
    const used = new Set((node.data.inputs ?? []).map(input => input.name));
    let nodeChanged = false;
    const file_exports = node.data.file_exports.map(input => {
      const wire = wires.find(wire => wire.target === node.id && wire.targetHandle === dataPinId("input_mapping", input.id));
      const source = graph.nodes.find(source => source.id === wire?.source);
      const requested = source?.type === "file_export"
        ? getUtilityNodeOutputLabel(source.type, source.data.label)!
        : input.name;
      let name = requested;
      for (let suffix = 2; used.has(name); suffix += 1) name = `${requested}_${suffix}`;
      used.add(name);
      if (name === input.name) return input;
      nodeChanged = true;
      return { ...input, name };
    });
    if (!nodeChanged) return node;
    changed = true;
    return { ...node, data: { ...node.data, file_exports } };
  });
  return changed ? { ...graph, nodes } : graph;
}

/**
 * Returns the stable runtime channel used for a connected output pin.
 * This is deliberately based on node identity and handle identity rather than
 * a user-editable memory mapping or node label.
 */
export function dataConnectionChannelKey(source: string, sourceHandle: string) {
  return `__pin__:${encodeURIComponent(source)}:${encodeURIComponent(sourceHandle)}`;
}

export interface CompiledPinBindings {
  nodes: ManifestNode[];
  internalStateSchema: Record<string, string>;
}

function validDataConnection(nodeById: Map<string, ManifestNode>, wire: CanvasDataConnection) {
  const source = nodeById.get(wire.source);
  const target = nodeById.get(wire.target);
  if (!source || !target || source === target) return false;
  const sourcePin = parseDataPin(wire.sourceHandle);
  const targetPin = parseDataPin(wire.targetHandle);
  return Boolean(
    sourcePin &&
      targetPin &&
      hasPersistedDataPin(source, sourcePin, "output") &&
      hasPersistedDataPin(target, targetPin, "input")
  );
}

/** Compile persisted data wires into private channels owned by each output pin. */
export function compilePinBindings(
  nodes: ManifestNode[],
  dataConnections: CanvasDataConnection[],
  resolveOutputType?: (
    node: ManifestNode,
    field: "output_mapping" | "initialization_mapping",
    key: string
  ) => string | undefined,
): CompiledPinBindings {
  const internalStateSchema: Record<string, string> = {};
  const compiledNodes = nodes.map(node => {
    const data = { ...node.data };
    // Unwired inputs can hold explicit constants, but never named state aliases.
    if (data.input_mapping) {
      data.input_mapping = Object.fromEntries(Object.entries(data.input_mapping).filter(([, value]) =>
        Array.isArray(value) ? value.length > 0 && value.every(isNodeInputConstantBinding) : isNodeInputConstantBinding(value)
      ));
    }
    if (node.type !== "response") {
      const field = node.type === "trigger" ? "initialization_mapping" : "output_mapping";
      const keys = node.type === "trigger"
        ? Object.keys(node.data.expected_payload ?? {})
        : Object.keys(node.data.output_mapping ?? {});
      data[field] = Object.fromEntries(keys.map(key => {
        const channel = dataConnectionChannelKey(node.id, dataPinId(field, key));
        internalStateSchema[channel] = resolveOutputType?.(node, field, key) ?? "unknown";
        return [key, channel];
      }));
    }
    return { ...node, data } as ManifestNode;
  });
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const compiledById = new Map(compiledNodes.map(node => [node.id, node]));
  for (const wire of dataConnections.filter(wire => validDataConnection(nodeById, wire))) {
    const target = compiledById.get(wire.target)!;
    const pin = parseDataPin(wire.targetHandle)!;
    const original = (nodeById.get(wire.target)!.data.input_mapping as NodeInputMapping | undefined)?.[pin.key];
    const channel = dataConnectionChannelKey(wire.source, wire.sourceHandle);
    target.data.input_mapping = {
      ...(target.data.input_mapping as NodeInputMapping | undefined),
      [pin.key]: Array.isArray(original) && target.type !== "pack_object" ? [channel] : channel,
    };
  }
  return { nodes: compiledNodes, internalStateSchema };
}

export function activeDataConnections(graph: GraphSnapshot): CanvasDataConnection[] {
  const nodeById = new Map(graph.nodes.map(node => [node.id, node]));
  return (graph.editor?.dataConnections ?? []).filter(wire =>
    validDataConnection(nodeById, wire)
  );
}

export function disconnectDataWire(
  graph: GraphSnapshot,
  id: string,
  options: {
    preserveObjectSplitDerivations?: boolean;
    preserveBranchInput?: boolean;
    preservePackObjectInput?: boolean;
    preserveResponseInput?: boolean;
    preserveInterruptInput?: boolean;
    preserveFileExportInput?: boolean;
    preserveBuildArrayInput?: boolean;
    preserveToolInput?: boolean;
  } = {},
): GraphSnapshot {
  const wire = graph.editor?.dataConnections?.find(connection => connection.id === id);
  if (!wire) return graph;
  const targetPin = parseDataPin(wire.targetHandle);
  const path = dataConnectionPath(graph, wire);
  const target = graph.nodes.find(node => node.id === wire.target);
  const disconnectsObjectSplitInput =
    target?.type === "split_object" &&
    targetPin?.field === "input_mapping" &&
    targetPin.key === "object";
  const clearObjectSplit =
    disconnectsObjectSplitInput && !options.preserveObjectSplitDerivations;
  const disconnectsBranchInput =
    target?.type === "branch" &&
    targetPin?.field === "input_mapping" &&
    Boolean(target.data.inputs?.some(input => input.id === targetPin.key));
  const removeBranchInput =
    disconnectsBranchInput && !options.preserveBranchInput;
  const disconnectsPackObjectInput =
    target?.type === "pack_object" &&
    targetPin?.field === "input_mapping" &&
    Boolean(target.data.inputs?.some(input => input.id === targetPin.key));
  const removePackObjectInput =
    disconnectsPackObjectInput && !options.preservePackObjectInput;
  const disconnectsResponseInput =
    target?.type === "response" &&
    targetPin?.field === "input_mapping" &&
    Boolean(target.data.inputs?.some(input => input.id === targetPin.key) ||
      target.data.file_exports?.some(input => input.id === targetPin.key));
  const removeResponseInput = disconnectsResponseInput && !options.preserveResponseInput;
  const disconnectsInterruptInput =
    target?.type === "interrupt" &&
    targetPin?.field === "input_mapping" &&
    Boolean(target.data.inputs?.some(input => input.id === targetPin.key));
  const removeInterruptInput = disconnectsInterruptInput && !options.preserveInterruptInput;
  const disconnectsFileExportInput = target?.type === "file_export" &&
    targetPin?.field === "input_mapping" &&
    getFileExportInputs(target.data).some(input => input.id === targetPin.key);
  const removeFileExportInput = disconnectsFileExportInput && !options.preserveFileExportInput;
  const disconnectsBuildArrayInput =
    target?.type === "build_array" &&
    targetPin?.field === "input_mapping" &&
    Boolean(target.data.items?.some(item => item.id === targetPin.key));
  const removeBuildArrayInput =
    disconnectsBuildArrayInput && !options.preserveBuildArrayInput;
  const disconnectsToolInput =
    target?.type === "tool" &&
    targetPin?.field === "input_mapping" &&
    Object.hasOwn(target.data.tool?.input_schema ?? {}, targetPin.key) &&
    !graph.editor?.dataConnections?.some(connection =>
      connection.id !== id && connection.target === wire.target && connection.targetHandle === wire.targetHandle
    );
  const removeToolInput = disconnectsToolInput && !options.preserveToolInput;
  const clearBuildArrayOutput = removeBuildArrayInput && target?.type === "build_array" &&
    !(target.data.items ?? []).some(item => {
      if (item.id === targetPin?.key) return false;
      const binding = target.data.input_mapping?.[item.id];
      return typeof binding === "string"
        ? binding.length > 0
        : Array.isArray(binding) && binding.length > 0;
    });
  const nodes = graph.nodes.map(node => {
    if (node.id !== wire.target || !targetPin) return node;
    const mapping = { ...((node.data[targetPin.field] ?? {}) as Record<string, unknown>) };
    const value = mapping[targetPin.key];
    if (disconnectsObjectSplitInput || disconnectsBranchInput || disconnectsPackObjectInput || disconnectsResponseInput || disconnectsInterruptInput || disconnectsFileExportInput || disconnectsBuildArrayInput || disconnectsToolInput || value === path) delete mapping[targetPin.key];
    else if (Array.isArray(value)) {
      const remaining = value.filter(item => item !== path);
      if (remaining.length > 0) mapping[targetPin.key] = remaining;
      else delete mapping[targetPin.key];
    }
    else if (!path) return node;
    return { ...node, data: {
      ...node.data,
      ...(clearObjectSplit ? { label: "Unpack Object" } : {}),
      ...(node.type === "file_export" ? {
        inputs: removeFileExportInput
          ? getFileExportInputs(node.data).filter(input => input.id !== targetPin.key)
          : getFileExportInputs(node.data),
      } : {}),
      [targetPin.field]: mapping,
    } } as ManifestNode;
  });
  let next: GraphSnapshot = {
    ...graph,
    nodes,
    editor: {
      ...graph.editor,
      dataConnections: graph.editor?.dataConnections?.filter(connection => connection.id !== id),
    },
  };
  if (removeBranchInput && targetPin) {
    next = {
      ...next,
      nodes: next.nodes.map(node => node.id === wire.target && node.type === "branch"
        ? {
            ...node,
            data: {
              ...node.data,
              inputs: (node.data.inputs ?? []).filter(input => input.id !== targetPin.key),
              routes: (node.data.routes ?? []).map(route => ({
                ...route,
                criterion: route.criterion.filter(segment =>
                  segment.type !== "input" || segment.inputId !== targetPin.key
                ),
              })),
            },
          }
        : node),
    };
  }
  if (removeInterruptInput && targetPin) {
    next = {
      ...next,
      nodes: next.nodes.map(node => node.id === wire.target && node.type === "interrupt"
        ? {
            ...node,
            data: {
              ...node.data,
              inputs: (node.data.inputs ?? []).filter(input => input.id !== targetPin.key),
              ...(node.data.prompt ? {
                prompt: node.data.prompt.filter(segment =>
                  segment.type !== "input" || segment.inputId !== targetPin.key),
              } : {}),
            },
          }
        : node),
    };
  }
  if ((removePackObjectInput || removeResponseInput) && targetPin) {
    next = {
      ...next,
      nodes: next.nodes.map(node => node.id === wire.target && (node.type === "pack_object" || node.type === "response")
        ? {
            ...node,
            data: {
              ...node.data,
              inputs: (node.data.inputs ?? []).filter(input => input.id !== targetPin.key),
              ...(node.type === "response" ? { file_exports: (node.data.file_exports ?? []).filter(input => input.id !== targetPin.key) } : {}),
            },
          }
        : node),
    };
  }
  if (removeToolInput && targetPin) {
    next = {
      ...next,
      nodes: next.nodes.map(node => {
        if (node.id !== wire.target || node.type !== "tool" || !node.data.tool) return node;
        const input_schema = { ...node.data.tool.input_schema };
        const input_mapping = { ...node.data.input_mapping };
        delete input_schema[targetPin.key];
        delete input_mapping[targetPin.key];
        return { ...node, data: { ...node.data, input_mapping, tool: { ...node.data.tool, input_schema } } };
      }),
    };
  }
  if (removeBuildArrayInput && targetPin) {
    next = {
      ...next,
      nodes: next.nodes.map(node => {
        if (node.id !== wire.target || node.type !== "build_array") return node;
        const items = (node.data.items ?? []).filter(item => item.id !== targetPin.key);
        return {
          ...node,
          data: {
            ...node.data,
            items,
            ...(clearBuildArrayOutput ? { item_type: undefined } : {}),
          },
        };
      }),
    };
  }
  if (!clearObjectSplit && !clearBuildArrayOutput) return next;

  const derivedOutputWires = next.editor?.dataConnections?.filter(connection => {
    const sourcePin = parseDataPin(connection.sourceHandle);
    return connection.source === wire.target && sourcePin?.field === "output_mapping";
  }) ?? [];
  next = derivedOutputWires.reduce(
    (current, connection) => disconnectDataWire(current, connection.id),
    next,
  );
  if (clearBuildArrayOutput) {
    return {
      ...next,
      nodes: next.nodes.map(node => node.id === wire.target && node.type === "build_array"
        ? { ...node, data: { ...node.data, output_mapping: {} } }
        : node),
    };
  }
  next = {
    ...next,
    nodes: next.nodes.map(node => node.id === wire.target && node.type === "split_object"
      ? { ...node, data: { ...node.data, properties: {}, output_mapping: {} } }
      : node),
  };
  return next;
}

/** Moves an output pin to a new key while keeping its outgoing wires and their bindings. */
export function renameOutputPin(
  graph: GraphSnapshot,
  nodeId: string,
  previousKey: string,
  key: string,
  field: "output_mapping" | "initialization_mapping" = "output_mapping",
): GraphSnapshot {
  const source = graph.nodes.find(node => node.id === nodeId);
  if (!source || previousKey === key) return graph;
  const previousHandle = dataPinId(field, previousKey);
  const handle = dataPinId(field, key);
  const outputMapping = { ...((source.data[field] ?? {}) as Record<string, string>) };
  const previousPath = mappingValue(source, previousHandle) as string | undefined;
  // Default paths mirror the key, so they follow the rename; custom paths are kept.
  const path = !previousPath || previousPath === previousKey ? key : previousPath;
  delete outputMapping[previousKey];
  outputMapping[key] = path;
  const wires = graph.editor?.dataConnections?.filter(wire => wire.source === nodeId && wire.sourceHandle === previousHandle) ?? [];
  const nodes = graph.nodes.map(node => {
    if (node.id === nodeId) return { ...node, data: { ...node.data, [field]: outputMapping } } as ManifestNode;
    const targets = wires.flatMap(wire => {
      const pin = wire.target === node.id ? parseDataPin(wire.targetHandle) : null;
      return pin ? [pin] : [];
    });
    if (!targets.length || !previousPath || previousPath === path) return node;
    const data = { ...node.data } as Record<string, unknown>;
    for (const pin of targets) {
      const mapping = { ...((data[pin.field] ?? {}) as Record<string, unknown>) };
      const value = mapping[pin.key];
      mapping[pin.key] = Array.isArray(value)
        ? value.map(item => item === previousPath ? path : item)
        : value === previousPath ? path : value;
      data[pin.field] = mapping;
    }
    return { ...node, data } as ManifestNode;
  });
  return {
    ...graph,
    nodes,
    editor: {
      ...graph.editor,
      dataConnections: graph.editor?.dataConnections?.map(wire =>
        wire.source === nodeId && wire.sourceHandle === previousHandle ? { ...wire, sourceHandle: handle } : wire),
    },
  };
}

export function disconnectDataPins(graph: GraphSnapshot, nodeId: string, handles: Iterable<string>): GraphSnapshot {
  const handleSet = new Set(handles);
  if (handleSet.size === 0) return graph;
  const wires = graph.editor?.dataConnections?.filter(wire =>
    (wire.source === nodeId && handleSet.has(wire.sourceHandle)) ||
    (wire.target === nodeId && handleSet.has(wire.targetHandle))
  ) ?? [];
  return wires.reduce((next, wire) => disconnectDataWire(next, wire.id), graph);
}

export type DataTypeDescriptor = { label: string; isArray: boolean };
export type DataTypeResolution = DataTypeDescriptor | null | undefined;

/**
 * Disconnect saved wires whose current endpoint schemas no longer match.
 * `undefined` means an endpoint definition is not loaded yet; `null` means
 * the definition is loaded but the referenced pin no longer exists.
 */
export function disconnectIncompatibleDataWires(
  graph: GraphSnapshot,
  resolveType: (node: ManifestNode, handle: string) => DataTypeResolution,
): GraphSnapshot {
  return (graph.editor?.dataConnections ?? []).reduce((next, wire) => {
    const source = next.nodes.find(node => node.id === wire.source);
    const target = next.nodes.find(node => node.id === wire.target);
    if (!source || !target) return disconnectDataWire(next, wire.id);

    const sourceType = resolveType(source, wire.sourceHandle);
    const targetType = resolveType(target, wire.targetHandle);
    if (sourceType === undefined || targetType === undefined) return next;
    if (
      sourceType === null ||
      targetType === null ||
      !compatibleDataTypes(sourceType, targetType)
    ) {
      return disconnectDataWire(next, wire.id);
    }
    return next;
  }, graph);
}

const schemaValueType = (value: unknown) => {
  if (Array.isArray(value)) return "array<object>";
  if (value && typeof value === "object") return "object";
  return String(value ?? "unknown").trim().toLowerCase().replace(/\?$/, "");
};

/** Refresh connected Unpack Object nodes after a producer's object schema changes. */
export function repopulateConnectedObjectSplits(
  graph: GraphSnapshot,
  changedSourceNodeIds: Iterable<string>,
  getProperties: (source: ManifestNode, sourceKey: string) => StructuredSchemaDefinition | undefined,
): GraphSnapshot {
  let next = graph;
  const pending = [...changedSourceNodeIds];
  const visited = new Set<string>();

  while (pending.length > 0) {
    const sourceId = pending.shift()!;
    if (visited.has(sourceId)) continue;
    visited.add(sourceId);

    const source = next.nodes.find(node => node.id === sourceId);
    if (!source) continue;
    const connections = activeDataConnections(next).filter(wire => {
      const targetPin = parseDataPin(wire.targetHandle);
      return wire.source === sourceId && targetPin?.field === "input_mapping" && targetPin.key === "object";
    });

    for (const wire of connections) {
      const sourcePin = parseDataPin(wire.sourceHandle);
      const target = next.nodes.find(node => node.id === wire.target);
      if (!sourcePin || target?.type !== "split_object") continue;
      const properties = getProperties(source, sourcePin.key);
      if (!properties) continue;

      const currentProperties = target.data.properties ?? {};
      if (JSON.stringify(currentProperties) === JSON.stringify(properties)) continue;
      const invalidatedKeys = Object.keys(currentProperties).filter(key =>
        !Object.hasOwn(properties, key) || schemaValueType(currentProperties[key]) !== schemaValueType(properties[key])
      );

      // Disconnect before pruning output mappings so downstream bindings can
      // still be resolved and removed from their target nodes.
      next = disconnectDataPins(
        next,
        target.id,
        invalidatedKeys.map(key => dataPinId("output_mapping", key)),
      );
      next = {
        ...next,
        nodes: next.nodes.map(node => node.id === target.id && node.type === "split_object" ? {
          ...node,
          data: {
            ...node.data,
            properties,
            output_mapping: Object.fromEntries(
              Object.entries(node.data.output_mapping ?? {}).filter(([key]) => Object.hasOwn(properties, key))
            ),
          },
        } : node),
      };
      pending.push(target.id);
    }
  }

  return renameResponseFileExports(renameObjectConsumerInputs(next));
}

/** One wire per input, fan-out from outputs. Replacing a wire replaces its binding. */
export function connectDataWire(
  graph: GraphSnapshot,
  wire: CanvasDataConnection,
  arrayInput: boolean,
  getProperties?: (source: ManifestNode, sourceKey: string) => StructuredSchemaDefinition | undefined,
): GraphSnapshot {
  const sourcePin = parseDataPin(wire.sourceHandle);
  const targetPin = parseDataPin(wire.targetHandle);
  if (!sourcePin || !targetPin || !["output_mapping", "initialization_mapping"].includes(sourcePin.field) || targetPin.field !== "input_mapping") return graph;
  if (wire.source === wire.target || !graph.nodes.some(node => node.id === wire.source) || !graph.nodes.some(node => node.id === wire.target)) return graph;
  const target = graph.nodes.find(node => node.id === wire.target);
  if (target?.type === "response" && targetPin.field === "input_mapping" && targetPin.key === RESPONSE_ADD_FILE_EXPORT_ID) {
    const source = graph.nodes.find(node => node.id === wire.source);
    if (source?.type !== "file_export" || sourcePin.key !== "file") return graph;
    const inputId = `export_${wire.id}`;
    return connectDataWire({ ...graph, nodes: graph.nodes.map(node => node.id === target.id && node.type === "response"
      ? { ...node, data: { ...node.data, file_exports: [...(node.data.file_exports ?? []), { id: inputId, name: getUtilityNodeOutputLabel(source.type, source.data.label)! }] } }
      : node) }, { ...wire, targetHandle: dataPinId("input_mapping", inputId) }, false, getProperties);
  }
  const connectedObjectName =
    target?.type === "split_object" &&
    targetPin.field === "input_mapping" &&
    targetPin.key === "object"
      ? dataConnectionSourceName(graph, wire)
      : undefined;
  const path = dataConnectionPath(graph, wire) || (graph.nodes.find(node => node.id === wire.source)?.type === "split_object"
    ? objectSplitOutputKey(wire.source, sourcePin.key)
    : `${wire.source}_${sourcePin.key}`.replace(/[^a-zA-Z0-9_]/g, "_"));
  const nodes = graph.nodes.map(node => {
    if (node.id !== wire.source && node.id !== wire.target) return node;
    const pin = node.id === wire.source ? sourcePin : targetPin;
    // A Pack Object property binds one whole value, even when it is an array.
    const value = node.id === wire.target && arrayInput && node.type !== "pack_object" ? [path] : path;
    return { ...node, data: {
      ...node.data,
      ...(node.id === wire.target && connectedObjectName
        ? { label: `Unpack ${connectedObjectName}` }
        : {}),
      [pin.field]: { ...((node.data[pin.field] ?? {}) as Record<string, unknown>), [pin.key]: value },
    } } as ManifestNode;
  });
  const others = activeDataConnections(graph).filter(connection => connection.id !== wire.id && !(connection.target === wire.target && connection.targetHandle === wire.targetHandle));
  const connected = { ...graph, nodes, editor: { ...graph.editor, dataConnections: [...others, wire] } };
  // Refresh from the producer before replacing the immediate split's schema;
  // this preserves the old schema for invalidation and updates nested splits.
  return getProperties
    ? repopulateConnectedObjectSplits(connected, [wire.source, wire.target], getProperties)
    : renameResponseFileExports(renameObjectConsumerInputs(connected));
}

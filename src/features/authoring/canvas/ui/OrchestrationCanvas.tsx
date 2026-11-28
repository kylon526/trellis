"use client";

import {
  useState,
  useContext,
  useCallback,
  useMemo,
  forwardRef,
  useImperativeHandle,
  useEffect,
  useRef,
} from "react";
import {
  ReactFlow,
  Controls,
  ControlButton,
  Background,
  useNodesState,
  useEdgesState,
  addEdge,
  Connection,
  ReactFlowProvider,
  Position,
  useReactFlow,
  Node,
  NodeChange,
  EdgeChange,
  useViewport,
  useNodesInitialized,
  useStore,
  useStoreApi,
  getBezierPath,
  type FinalConnectionState,
  type OnConnectStartParams,
  type OnBeforeDelete,
  type OnNodeDrag,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import {
  Settings2,
  Trash2,
  ArrowRightLeft,
  ArrowDown,
  ArrowUp,
  Plus,
  X,
  Loader2,
  Database,
  KeyRound,
  Pencil,
  Copy,
  CopyPlus,
  Unplug,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { buildProjectHref, useProject } from "@/src/features/platform";
import type {
  CanvasNodeType,
  ModelConfig,
  BranchInputType,
  BranchNodeData,
  BuildArrayNodeData,
  ConstantValueNodeData,
  UtilityValueType,
  ManifestEdge,
  ManifestNode,
  NodeInputMappingValue,
  OrchestrationConfig,
  StructuredSchemaDefinition,
} from "@/src/features/authoring";
import {
  getNodeToolDefinition,
  createDefaultModelConfig,
  resolveModelId,
  TOOL_ADD_INPUT_ID,
  getEditableOutputs,
  removeSchemaOutput,
  schemaTypeLabel,
  setSchemaOutput,
  withEditableOutputs,
  BUILD_ARRAY_ADD_INPUT_ID,
  BRANCH_ADD_INPUT_ID,
  PACK_OBJECT_ADD_INPUT_ID,
  RESPONSE_ADD_INPUT_ID,
  INTERRUPT_ADD_INPUT_ID,
  RESPONSE_ADD_FILE_EXPORT_ID,
  FILE_EXPORT_ADD_CONTENT_ID,
  branchRouteHandle,
  parseBranchRouteHandle,
  getConflictingExecutionEdgeIds,
  utilityValueOutputKey,
} from "@/src/features/authoring";
import type {
  MCPServerConfig,
  McpToolDefinition,
  McpJsonSchema,
} from "@/src/features/capabilities";
import {
  getMcpInputSchema,
  getMcpOutputSchema,
  getNonNullableMcpSchema,
} from "@/src/features/capabilities/mcp-tool-schema";
import { useToast } from "@/src/components/layout/Toast";
import { ToolDefinitionEditor } from "./ToolDefinitionEditor";
import { ModelConfigSelector } from "@/src/features/authoring/ui/ModelConfigSelector";
import { getInterruptMemoryKey } from "@/src/features/authoring/interrupt-memory";
import {
  buildCanvasNodeDraftData,
  getUtilityNodeOutputLabel,
  type PendingCanvasNodeDraft,
} from "../node-label-drafts";
import { ShiftEdge } from "./edges/ShiftEdge";
import {
  ConstantValueEditor,
  getDefaultConstantValue,
  hasConstantInputBinding,
  isInputMappingCompatible,
} from "./NodeInputMappingEditor";
import { BlueprintNode, BlueprintConnectionLine, BlueprintContext, CanvasEditContext, BLUEPRINT_EXECUTION_PIN_Y_OFFSET, type BlueprintPin } from "./BlueprintNode";
import { CanvasActionMenu, type CanvasAction } from "./CanvasActionMenu";
import { NodeContextMenu, type NodeContextAction } from "./NodeContextMenu";
import { BranchTemplateEditor } from "./BranchTemplateEditor";
import { getInterruptPromptSegments } from "@/src/features/authoring";
import { CANVAS_NODE_THEMES } from "./canvasNodeTheme";
import { DataBindingEdge } from "./edges/DataBindingEdge";
import { activeDataConnections, compatibleDataTypes, connectDataWire, renameResponseFileExports, dataConnectionSourceName, dataPinId, dataTypeColor, disconnectDataPins, disconnectDataWire, disconnectIncompatibleDataWires, isDataPin, isDataWire, parseDataPin, renameOutputPin, repopulateConnectedObjectSplits, type DataTypeResolution } from "../data-connections";
import {
  getMcpInputTypeDescriptor,
  getNodeDataPinDefinitions,
  getToolInputTypeDescriptor,
  resolveDataPinDefinition,
  UNKNOWN_DATA_PIN_TYPE,
} from "../data-pin-definitions";
import type { CanvasDataConnection } from "@/src/features/authoring/manifest-types";
import { GraphHistory, graphSnapshot, copyGraphSelection, pasteGraphSelection, type GraphSnapshot } from "../graph-editing";
import { getUnconnectedRequiredInputs } from "../required-inputs";
import {
  describeDataConnectionAvailabilityIssue,
  getDataConnectionAvailabilityIssues,
  getExecutionTopology,
} from "../../../execution/skills/runtime/execution-topology";
import { isStructuredSchemaDefinition } from "@/src/features/authoring/manifest-types";
import { WorkspaceOverlayPanel } from "@/src/components/layout/WorkspaceOverlayPanel";
import { confirmWorkspaceChange } from "@/src/features/authoring/workspace/unsavedChangesRegistry";
import {
  inferStructuredSchemaDefinition,
  markNullableObjectSchema,
  splitNullableObjectSchema,
} from "@/src/features/authoring/schema-utils";

const getMcpObjectProperties = (input: McpJsonSchema | undefined): StructuredSchemaDefinition | undefined => {
  const schema = getNonNullableMcpSchema(input);
  if (!schema?.properties) return undefined;
  return Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => {
    const optional = !Array.isArray(schema.required) || !schema.required.includes(key);
    const nested = getMcpObjectProperties(value);
    if (nested) return [key, markNullableObjectSchema(nested, optional)];
    const descriptor = getMcpInputTypeDescriptor(value);
    return [key, `${descriptor.label}${optional ? "?" : ""}`];
  }));
};

const nodeTypes = {
  constant_value: BlueprintNode,
  build_array: BlueprintNode,
  file_export: BlueprintNode,
  split_object: BlueprintNode,
  pack_object: BlueprintNode,
  tool: BlueprintNode,
  interrupt: BlueprintNode,
  trigger: BlueprintNode,
  response: BlueprintNode,
  branch: BlueprintNode,
  mcp_node: BlueprintNode,
};

const UTILITY_VALUE_TYPES: { value: UtilityValueType; label: string }[] = [
  { value: "string", label: "String" },
  { value: "number", label: "Number" },
  { value: "boolean", label: "Boolean" },
  { value: "object", label: "Object" },
];

const BRANCH_INPUT_TYPES = new Set<BranchInputType>([
  "unknown",
  "string",
  "number",
  "integer",
  "boolean",
  "object",
  "array<string>",
  "array<number>",
  "array<integer>",
  "array<boolean>",
  "array<object>",
]);

const descriptorDynamicInputType = (
  descriptor: { label: string }
): BranchInputType => {
  const normalized = descriptor.label.toLowerCase().replace(/^(.+)\[\]$/, "array<$1>");
  return BRANCH_INPUT_TYPES.has(normalized as BranchInputType)
    ? normalized as BranchInputType
    : "unknown";
};

const dynamicInputName = (
  sourcePin: { key: string; label?: string },
  inputs: readonly { id: string; name: string }[],
  currentInputId?: string,
  reservedNames: readonly string[] = [],
) => {
  const requestedName = (sourcePin.label ?? sourcePin.key)
    .replace(/[^a-zA-Z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "") || "value";
  const existingNames = new Set(
    inputs
      .filter(input => input.id !== currentInputId)
      .map(input => input.name).concat(reservedNames)
  );
  let name = requestedName;
  for (let suffix = 2; existingNames.has(name); suffix += 1) {
    name = `${requestedName}_${suffix}`;
  }
  return name;
};

/** Adds a required Tool input named after the value connected to Add input. */
const addConnectedToolInput = (
  node: ManifestNode,
  sourcePin: { key: string; label?: string; descriptor: { label: string } },
) => {
  if (node.type !== "tool" || !node.data.tool) return undefined;
  const inputSchema = node.data.tool.input_schema ?? {};
  const key = dynamicInputName(sourcePin, [], undefined, Object.keys(inputSchema));
  const tool = { ...node.data.tool, input_schema: { ...inputSchema, [key]: descriptorDynamicInputType(sourcePin.descriptor) } };
  return { key, node: { ...node, data: { ...node.data, tool } } as ManifestNode };
};

const connectedVariableName = (sourcePin: { key: string; label?: string }) =>
  sourcePin.label?.trim() || sourcePin.key;

const renameConnectedDynamicInputs = (
  nodes: ManifestNode[],
  wires: CanvasDataConnection[],
  sourceNodeId: string,
  outputLabel: string,
) => {
  const outgoing = wires.filter(wire => wire.source === sourceNodeId);
  if (outgoing.length === 0) return nodes;

  return nodes.map(node => {
    const connectedInputs = outgoing.flatMap(wire => {
      if (wire.target !== node.id) return [];
      const sourcePin = parseDataPin(wire.sourceHandle);
      const targetPin = parseDataPin(wire.targetHandle);
      return sourcePin?.field === "output_mapping" &&
        targetPin?.field === "input_mapping"
        ? [{ sourcePin, targetPin }]
        : [];
    });
    if (connectedInputs.length === 0) return node;

    if (node.type === "build_array") {
      const inputIds = new Set(connectedInputs.map(({ targetPin }) => targetPin.key));
      return {
        ...node,
        data: {
          ...node.data,
          items: (node.data.items ?? []).map(item => inputIds.has(item.id)
            ? { ...item, name: connectedVariableName({ key: "value", label: outputLabel }) }
            : item),
        },
      };
    }
    if (node.type !== "branch" && node.type !== "pack_object" && node.type !== "response" && node.type !== "interrupt" && node.type !== "file_export") return node;

    let inputs = node.data.inputs ?? [];
    for (const { sourcePin, targetPin } of connectedInputs) {
      if (!inputs.some(input => input.id === targetPin.key)) continue;
      inputs = inputs.map(input => input.id === targetPin.key
        ? {
            ...input,
            name: dynamicInputName(
              { key: sourcePin.key, label: outputLabel },
              inputs,
              input.id,
              node.type === "response" ? (node.data.file_exports ?? []).map(input => input.name) : [],
            ),
          }
        : input);
    }
    return { ...node, data: { ...node.data, inputs } } as ManifestNode;
  });
};

const defaultUtilityValue = (type: UtilityValueType) => getDefaultConstantValue(type);

const descriptorUtilityValueType = (descriptor: { constantKind: string }): UtilityValueType | undefined => {
  if (descriptor.constantKind === "integer") return "number";
  return ["string", "number", "boolean", "object"].includes(descriptor.constantKind)
    ? descriptor.constantKind as UtilityValueType
    : undefined;
};

const buildCanvasNode = (
  id: string,
  draft: PendingCanvasNodeDraft,
  label: string,
): ManifestNode => ({
  id,
  type: draft.type,
  position: draft.position,
  data: draft.type === "pack_object"
    ? {
        ...buildCanvasNodeDraftData(draft, label),
        output_mapping: { object: utilityValueOutputKey(id) },
      }
    : draft.type === "file_export"
      ? { ...buildCanvasNodeDraftData(draft, label), output_mapping: { file: utilityValueOutputKey(id) } }
    : draft.type === "constant_value"
      ? {
          ...buildCanvasNodeDraftData(draft, label),
          output_mapping: { value: utilityValueOutputKey(id) },
        }
      : buildCanvasNodeDraftData(draft, label),
} as ManifestNode);

const resolveDataPinType = (
  node: ManifestNode,
  handle: string,
  mcpTools: Record<string, McpToolDefinition[]>,
): DataTypeResolution => {
  const pin = parseDataPin(handle);
  if (!pin) return null;
  const resolved = resolveDataPinDefinition(node, pin, {
    mcpTools,
  });
  return resolved === null ? null : resolved?.descriptor;
};

const resolveSplitSourceProperties = (
  node: ManifestNode | undefined,
  key: string,
  mcpTools: Record<string, McpToolDefinition[]>,
) => {
  if (
    node?.type === "constant_value" &&
    key === "value" &&
    node.data.value_type === "object"
  ) {
    return inferStructuredSchemaDefinition(node.data.value);
  }
  if (node?.type === "pack_object" && key === "object") {
    return Object.fromEntries(
      (node.data.inputs ?? []).map(input => [input.name, input.type])
    );
  }
  if (node?.type === "mcp_node") {
    const tool = mcpTools[String(node.data.serverId)]?.find(
      candidate => candidate.name === node.data.toolName
    );
    if (!tool) return undefined;
    return getMcpObjectProperties(getMcpOutputSchema(tool)) ?? {};
  }
  const schema = node?.type === "trigger"
    ? node.data.expected_payload
    : node?.type === "split_object"
      ? node.data.properties
      : (node?.type === "tool" ? getNodeToolDefinition(node)?.output_schema : undefined);
  const value = schema?.[key];
  return isStructuredSchemaDefinition(value)
    ? splitNullableObjectSchema(value).schema
    : getToolInputTypeDescriptor(value).label === "object"
      ? {}
      : undefined;
};
const edgeTypes = { shiftEdge: ShiftEdge, dataBinding: DataBindingEdge };

const HistoryArrowIcon = ({ direction }: { direction: "undo" | "redo" }) => (
  <svg
    aria-hidden="true"
    viewBox="0 0 24 24"
    style={{ maxWidth: "none", maxHeight: "none" }}
  >
    <path
      d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11Z"
      transform={direction === "redo" ? "translate(24 0) scale(-1 1)" : undefined}
    />
  </svg>
);

const InteractivityControl = () => {
  const store = useStoreApi();
  const isInteractive = useStore(
    (state) =>
      state.nodesDraggable ||
      state.nodesConnectable ||
      state.elementsSelectable
  );

  return (
    <ControlButton
      aria-label="Toggle Interactivity"
      title="Toggle Interactivity"
      className="react-flow__controls-interactive"
      onClick={() => {
        store.setState({
          nodesDraggable: !isInteractive,
          nodesConnectable: !isInteractive,
          elementsSelectable: !isInteractive,
        });
      }}
    >
      <svg aria-hidden="true" viewBox="0 0 25 32">
        <path
          d={
            isInteractive
              ? "M21.333 10.667H19.81V7.619C19.81 3.429 16.38 0 12.19 0c-4.114 1.828-1.37 2.133.305 2.438 1.676.305 4.42 2.59 4.42 5.181v3.048H3.047A3.056 3.056 0 000 13.714v15.238A3.056 3.056 0 003.048 32h18.285a3.056 3.056 0 003.048-3.048V13.714a3.056 3.056 0 00-3.048-3.047zM12.19 24.533a3.056 3.056 0 01-3.047-3.047 3.056 3.056 0 013.047-3.048 3.056 3.056 0 013.048 3.048 3.056 3.056 0 01-3.048 3.047z"
              : "M21.333 10.667H19.81V7.619C19.81 3.429 16.38 0 12.19 0 8 0 4.571 3.429 4.571 7.619v3.048H3.048A3.056 3.056 0 000 13.714v15.238A3.056 3.056 0 003.048 32h18.285a3.056 3.056 0 003.048-3.048V13.714a3.056 3.056 0 00-3.048-3.047zM12.19 24.533a3.056 3.056 0 01-3.047-3.047 3.056 3.056 0 013.047-3.048 3.056 3.056 0 013.048 3.048 3.056 3.056 0 01-3.048 3.047zm4.724-13.866H7.467V7.619c0-2.59 2.133-4.724 4.723-4.724 2.591 0 4.724 2.133 4.724 4.724v3.048z"
          }
        />
      </svg>
    </ControlButton>
  );
};

const SNAP_GRID_SIZE = 20;
const SNAP_GRID: [number, number] = [SNAP_GRID_SIZE, SNAP_GRID_SIZE];
const DEFAULT_CANVAS_ZOOM = 1;
const DEFAULT_CANVAS_VIEWPORT = { x: 0, y: 0, zoom: DEFAULT_CANVAS_ZOOM };
const DEFAULT_NODE_WIDTH = 240;
const DEFAULT_NODE_HEIGHT = 124;
const NODE_CLICK_DISTANCE = 10;
const NODE_DRAG_THRESHOLD = 10;
const COLLISION_SEARCH_STEPS = 80;
const HORIZONTAL_NODE_GAP = 20;

type ConnectionDragState = {
  nodeId: string;
  handleType: "source" | "target";
};

type ConnectionStartState = ConnectionDragState & {
  handleId: string | null;
  isData: boolean;
  handleElement: HTMLElement | null;
  initialPoint: { x: number; y: number };
};

type PendingConnectionPreview = {
  fromNodeId: string;
  fromHandleId: string | null;
  from: { x: number; y: number };
  to: { x: number; y: number };
  fromPosition: Position;
  toPosition: Position;
};

type ActionMenuState = {
  x: number;
  y: number;
  position: { x: number; y: number };
  createdNodeAnchor?: "top-left" | "top-right";
  connection?: { nodeId: string; type: "source" | "target"; handleId?: string | null };
  connectionPreview?: PendingConnectionPreview;
};

function PendingConnectionLine({ preview }: { preview: PendingConnectionPreview }) {
  const editor = useContext(BlueprintContext)!;
  const pin = editor.pins(preview.fromNodeId).find(candidate => dataPinId(candidate.field, candidate.key) === preview.fromHandleId);
  const [path] = getBezierPath({
    sourceX: preview.from.x,
    sourceY: preview.from.y,
    sourcePosition: preview.fromPosition,
    targetX: preview.to.x,
    targetY: preview.to.y,
    targetPosition: preview.toPosition,
  });

  return (
    <svg aria-hidden="true" data-testid="pending-connection-line"
      className="pointer-events-none absolute inset-0 z-40 h-full w-full overflow-visible">
      <path d={path} fill="none" stroke={pin ? dataTypeColor(pin.descriptor.label) : "#94a3b8"} strokeWidth={2} strokeDasharray="5 4" />
    </svg>
  );
}

const isDefaultCanvasViewport = (viewport?: OrchestrationConfig["viewport"]) =>
  !viewport ||
  (viewport.x === DEFAULT_CANVAS_VIEWPORT.x &&
    viewport.y === DEFAULT_CANVAS_VIEWPORT.y &&
    viewport.zoom === DEFAULT_CANVAS_VIEWPORT.zoom);

const getEventClientPoint = (event: MouseEvent | TouchEvent) => {
  if ("clientX" in event) {
    return { x: event.clientX, y: event.clientY };
  }

  const touch = event.changedTouches[0] || event.touches[0];
  return touch ? { x: touch.clientX, y: touch.clientY } : { x: 0, y: 0 };
};

const getActionMenuAnchor = (
  point: { x: number; y: number },
  bounds: DOMRect,
  horizontalAnchor: "left" | "right" = "left",
) => ({
  x: horizontalAnchor === "right"
    ? Math.min(bounds.width, Math.max(300, point.x - bounds.left))
    : Math.max(0, Math.min(point.x - bounds.left, bounds.width - 300)),
  y: Math.max(0, Math.min(point.y - bounds.top, bounds.height)),
});

const getNodeIdAtEventPoint = (event: MouseEvent | TouchEvent) => {
  const point = getEventClientPoint(event);
  const target = document.elementFromPoint(point.x, point.y);
  const nodeElement = target?.closest(".react-flow__node");

  return nodeElement instanceof HTMLElement
    ? nodeElement.dataset.id || null
    : null;
};

const isBodyDropConnectionAllowed = (
  connectionDrag: ConnectionDragState,
  droppedNode: Node | undefined
) => {
  if (!droppedNode || ["split_object", "pack_object", "constant_value", "build_array", "file_export"].includes(droppedNode.type ?? "") || droppedNode.id === connectionDrag.nodeId) return false;

  if (connectionDrag.handleType === "source") {
    return droppedNode.type !== "trigger";
  }

  return droppedNode.type !== "response";
};

type CanvasNodeBounds = Pick<ManifestNode, "id" | "position"> & {
  measured?: { width?: number; height?: number };
  width?: number;
  height?: number;
};

type CanvasRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

const getNodeRect = (node: CanvasNodeBounds): CanvasRect => {
  const width = node.measured?.width ?? node.width ?? DEFAULT_NODE_WIDTH;
  const height = node.measured?.height ?? node.height ?? DEFAULT_NODE_HEIGHT;

  return {
    left: node.position.x,
    top: node.position.y,
    right: node.position.x + width,
    bottom: node.position.y + height,
  };
};

const hasMeasuredNodeBounds = (node: CanvasNodeBounds | undefined) =>
  typeof (node?.measured?.width ?? node?.width) === "number" &&
  typeof (node?.measured?.height ?? node?.height) === "number";

const rectsOverlap = (a: CanvasRect, b: CanvasRect) =>
  a.left < b.right + HORIZONTAL_NODE_GAP &&
  a.right > b.left - HORIZONTAL_NODE_GAP &&
  a.top < b.bottom &&
  a.bottom > b.top;

const doesNodeOverlap = (
  candidate: CanvasNodeBounds,
  nodes: CanvasNodeBounds[]
) => {
  const candidateRect = getNodeRect(candidate);
  return nodes.some(
    (node) =>
      node.id !== candidate.id && rectsOverlap(candidateRect, getNodeRect(node))
  );
};

const snapCoordinate = (value: number, gridSize: number) =>
  Math.round(value / gridSize) * gridSize;

const snapCanvasPosition = (position: { x: number; y: number }) => ({
  x: snapCoordinate(position.x, SNAP_GRID[0]),
  y: snapCoordinate(position.y, SNAP_GRID[1]),
});

const getResolvedNodePosition = (
  candidate: CanvasNodeBounds,
  nodes: CanvasNodeBounds[]
) => {
  const origin = snapCanvasPosition(candidate.position);
  const snappedCandidate = { ...candidate, position: origin };
  const fixedNodes = nodes.filter((node) => node.id !== candidate.id);

  if (!doesNodeOverlap(snappedCandidate, fixedNodes)) {
    return origin;
  }

  const visited = new Set<string>();
  const isFree = (position: { x: number; y: number }) => {
    const key = `${position.x}:${position.y}`;
    if (visited.has(key)) return false;
    visited.add(key);

    return !doesNodeOverlap(
      { ...snappedCandidate, position },
      fixedNodes
    );
  };

  for (let step = 1; step <= COLLISION_SEARCH_STEPS; step += 1) {
    const candidates: { x: number; y: number }[] = [];

    for (let xStep = -step; xStep <= step; xStep += 1) {
      candidates.push({
        x: origin.x + xStep * SNAP_GRID[0],
        y: origin.y - step * SNAP_GRID[1],
      });
      candidates.push({
        x: origin.x + xStep * SNAP_GRID[0],
        y: origin.y + step * SNAP_GRID[1],
      });
    }

    for (let yStep = -step + 1; yStep <= step - 1; yStep += 1) {
      candidates.push({
        x: origin.x - step * SNAP_GRID[0],
        y: origin.y + yStep * SNAP_GRID[1],
      });
      candidates.push({
        x: origin.x + step * SNAP_GRID[0],
        y: origin.y + yStep * SNAP_GRID[1],
      });
    }

    candidates.sort(
      (a, b) =>
        Math.hypot(a.x - origin.x, a.y - origin.y) -
        Math.hypot(b.x - origin.x, b.y - origin.y)
    );

    const resolvedPosition = candidates.find(isFree);
    if (resolvedPosition) {
      return resolvedPosition;
    }
  }

  return origin;
};

const resolveMovedNodeCollisions = (
  currentNodes: ManifestNode[],
  movedNodeIds: Set<string>
) => {
  let resolvedNodes = currentNodes;
  let changed = false;

  movedNodeIds.forEach((nodeId) => {
    const node = resolvedNodes.find((item) => item.id === nodeId);
    if (!node) return;

    const resolvedPosition = getResolvedNodePosition(node, resolvedNodes);
    if (
      resolvedPosition.x === node.position.x &&
      resolvedPosition.y === node.position.y
    ) {
      return;
    }

    changed = true;
    resolvedNodes = resolvedNodes.map((item) =>
      item.id === nodeId ? { ...item, position: resolvedPosition } : item
    );
  });

  return { nodes: resolvedNodes, changed };
};

export interface OrchestrationCanvasRef {
  getCanvasData: () => OrchestrationConfig;
  getInferredStateSchema: () => Record<string, string>;
  getInputMappingValidationIssues: () => InputMappingValidationDetails[];
  getDataConnectionValidationIssues: () => string[];
  getUnconnectedRequiredInputs: () => InputMappingValidationDetails[];
  areRequiredInputDefinitionsAvailable: () => boolean;
  isInputMappingValidationPending: () => boolean;
  clearSelection: () => void;
}

export interface OrchestrationCanvasProps {
  initialData?: OrchestrationConfig;
  availableServers?: MCPServerConfig[];
  skillModel?: ModelConfig;
  activeNodeId?: string | null;
  fitViewOnMount?: boolean;
  fitViewMaxZoom?: number;
  readOnly?: boolean;
  capturedMcpTools?: Record<string, McpToolDefinition[]>;
  onSave?: () => void;
  onChange?: (data: OrchestrationConfig) => void;
  onSelectionChange?: (hasSelection: boolean) => void;
  onInferredStateSchemaChange?: (schema: Record<string, string>) => void;
  onInputMappingValidityChange?: (
    mappingKey: string,
    isValid: boolean,
    details?: InputMappingValidationDetails
  ) => void;
  onInputMappingValidationPendingChange?: (isPending: boolean) => void;
}

export interface InputMappingValidationDetails {
  nodeId: string;
  nodeLabel: string;
  inputKey: string;
}

const getUpstreamNodeIds = (
  targetNodeId: string,
  edges: Array<{ source: string; target: string }>
) => {
  const upstreamIds = new Set<string>();
  const pendingIds = [targetNodeId];

  while (pendingIds.length > 0) {
    const currentId = pendingIds.pop()!;
    edges
      .filter((edge) => edge.target === currentId)
      .forEach((edge) => {
        if (upstreamIds.has(edge.source)) return;
        upstreamIds.add(edge.source);
        pendingIds.push(edge.source);
      });
  }

  return upstreamIds;
};

const getSelectedMcpServerIds = (
  selectedNodeId: string | null,
  nodes: ManifestNode[],
  edges: Array<{ source: string; target: string }>
) => {
  const node = nodes.find((candidate) => candidate.id === selectedNodeId);
  const serverIds = new Set<string>();

  if (node?.type === "mcp_node" && typeof node.data.serverId === "string") {
    serverIds.add(node.data.serverId);
  } else if (node?.type === "response") {
    const upstreamIds = getUpstreamNodeIds(node.id, edges);
    nodes.forEach((candidate) => {
      if (
        candidate.type === "mcp_node" &&
        upstreamIds.has(candidate.id) &&
        typeof candidate.data.serverId === "string" &&
        typeof candidate.data.toolName === "string" &&
        candidate.data.toolName
      ) {
        serverIds.add(candidate.data.serverId);
      }
    });
  }

  nodes.forEach((candidate) => {
    if (
      candidate.type !== "mcp_node" ||
      typeof candidate.data.serverId !== "string"
    ) {
      return;
    }
    const inputMapping = (candidate.data.input_mapping || {}) as Record<
      string,
      NodeInputMappingValue
    >;
    if (Object.values(inputMapping).some(hasConstantInputBinding)) {
      serverIds.add(candidate.data.serverId);
    }
  });

  return [...serverIds].sort();
};

const getId = (type: string) => `${type}_${crypto.randomUUID()}`;

type StateFieldTouch = {
  nodeId: string;
  nodeLabel: string;
  nodeType: string;
  direction: "reads" | "writes";
  localField: string;
};

type StateFieldSummary = {
  key: string;
  typeHint: string;
  touches: StateFieldTouch[];
};

const DEFAULT_INTERRUPT_LABEL = "Interrupt";

const getInterruptLabelMemoryKey = (label: unknown) =>
  getInterruptMemoryKey(label, "human_input");

const hasInterruptLabelConflict = (
  nodes: Node[],
  label: unknown,
  ignoredNodeId?: string
) => {
  const memoryKey = getInterruptLabelMemoryKey(label);

  return nodes.some(
    (node) =>
      node.type === "interrupt" &&
      node.id !== ignoredNodeId &&
      getInterruptLabelMemoryKey(node.data?.label) === memoryKey
  );
};

const getUniqueInterruptLabel = (nodes: Node[]) => {
  if (!hasInterruptLabelConflict(nodes, DEFAULT_INTERRUPT_LABEL)) {
    return DEFAULT_INTERRUPT_LABEL;
  }

  let index = 1;
  let candidate = `${DEFAULT_INTERRUPT_LABEL}_${index}`;

  while (hasInterruptLabelConflict(nodes, candidate)) {
    index += 1;
    candidate = `${DEFAULT_INTERRUPT_LABEL}_${index}`;
  }

  return candidate;
};

type McpHeaderInput = {
  key: string;
  required: boolean;
};

const normalizeMcpHeaderInputs = (headers: unknown[]): McpHeaderInput[] => {
  const inputsByKey = new Map<string, McpHeaderInput>();

  headers.forEach((header: unknown) => {
    if (!header || typeof header !== "object") return;

    const key =
      "key" in header && typeof header.key === "string"
        ? header.key.trim()
        : "";

    if (!key) return;

    const required =
      !("required" in header) || typeof header.required !== "boolean"
        ? true
        : header.required;
    const existing = inputsByKey.get(key);

    inputsByKey.set(key, {
      key,
      required: existing ? existing.required || required : required,
    });
  });

  return Array.from(inputsByKey.values());
};

const getMcpNodeHeaderInputs = (
  node: Node,
  serversList: MCPServerConfig[]
): McpHeaderInput[] => {
  if (node.type !== "mcp_node" || typeof node.data?.serverId !== "string") {
    return [];
  }

  const server = serversList.find((item) => item.id === node.data.serverId);
  return normalizeMcpHeaderInputs(server?.custom_header_keys || []);
};

const getMcpHeaderInputs = (
  nodes: Node[],
  serversList: MCPServerConfig[]
): McpHeaderInput[] => {
  const inputsByKey = new Map<string, McpHeaderInput>();

  nodes.forEach((node) => {
    getMcpNodeHeaderInputs(node, serversList).forEach((header) => {
      const existing = inputsByKey.get(header.key);

      inputsByKey.set(header.key, {
        key: header.key,
        required: existing
          ? existing.required || header.required
          : header.required,
      });
    });
  });

  return Array.from(inputsByKey.values());
};

const applyMcpHeaderInputsToTriggerNodes = <TNode extends Node>(
  nodes: TNode[],
  serversList: MCPServerConfig[]
): { nodes: TNode[]; changed: boolean } => {
  const headerInputs = getMcpHeaderInputs(nodes, serversList);
  const hasExistingHeaderInputs = nodes.some(
    (node) =>
      (node.type === "trigger" || node.type === "mcp_node") &&
      Array.isArray(node.data?.custom_mcp_headers) &&
      node.data.custom_mcp_headers.length > 0
  );

  if (headerInputs.length === 0 && !hasExistingHeaderInputs) {
    return { nodes, changed: false };
  }

  let changed = false;
  const nextNodes = nodes.map((node) => {
    if (node.type === "mcp_node") {
      const nodeHeaderInputs = getMcpNodeHeaderInputs(node, serversList);
      const currentHeaders = Array.isArray(node.data?.custom_mcp_headers)
        ? (node.data.custom_mcp_headers as McpHeaderInput[])
        : [];
      const headersChanged =
        currentHeaders.length !== nodeHeaderInputs.length ||
        currentHeaders.some((header, index) => {
          const nextHeader = nodeHeaderInputs[index];
          return (
            !nextHeader ||
            header.key !== nextHeader.key ||
            header.required !== nextHeader.required
          );
        });

      if (!headersChanged) {
        return node;
      }

      changed = true;
      return {
        ...node,
        data: {
          ...node.data,
          custom_mcp_headers: nodeHeaderInputs,
        },
      } as TNode;
    }

    if (node.type !== "trigger") {
      return node;
    }

    const currentSchema = isStructuredSchemaDefinition(
      node.data?.expected_payload
    )
      ? node.data.expected_payload
      : {};
    const currentMapping = (node.data?.initialization_mapping || {}) as Record<
      string,
      string
    >;
    const currentHeaders = Array.isArray(node.data?.custom_mcp_headers)
      ? (node.data.custom_mcp_headers as McpHeaderInput[])
      : [];
    const currentHeaderKeys = new Set(
      currentHeaders
        .map((header) => header.key)
        .filter((key): key is string => typeof key === "string" && !!key)
    );
    const nextHeaderKeys = new Set(headerInputs.map((header) => header.key));
    let nextSchema = currentSchema;
    let nextMapping = currentMapping;
    let nodeChanged = false;

    [...currentHeaderKeys, ...nextHeaderKeys].forEach((key) => {
      if (key in nextMapping) {
        nextMapping =
          nextMapping === currentMapping ? { ...currentMapping } : nextMapping;
        delete nextMapping[key];
        nodeChanged = true;
      }
    });

    [...currentHeaderKeys, ...nextHeaderKeys].forEach((key) => {
      if (key in nextSchema) {
        nextSchema =
          nextSchema === currentSchema ? { ...currentSchema } : nextSchema;
        delete nextSchema[key];
        nodeChanged = true;
      }
    });

    const headersChanged =
      currentHeaders.length !== headerInputs.length ||
      currentHeaders.some((header, index) => {
        const nextHeader = headerInputs[index];
        return (
          !nextHeader ||
          header.key !== nextHeader.key ||
          header.required !== nextHeader.required
        );
      });

    if (headersChanged) {
      nodeChanged = true;
    }

    if (!nodeChanged) {
      return node;
    }

    changed = true;
    return {
      ...node,
      data: {
        ...node.data,
        expected_payload: nextSchema,
        initialization_mapping: nextMapping,
        custom_mcp_headers: headerInputs,
      },
    } as TNode;
  });

  return { nodes: nextNodes, changed };
};

const getSchemaTypeAtPath = (schema: unknown, path: string): string => {
  if (!schema || !path) return "unknown";
  const segments = path.split(".");
  let current: unknown = schema;

  for (const segment of segments) {
    if (Array.isArray(current)) current = current[0];
    if (!current || typeof current !== "object") return "unknown";
    current = (current as Record<string, unknown>)[segment];
  }

  if (Array.isArray(current)) {
    if (current.length === 0) return "array";
    return typeof current[0] === "object"
      ? "array<object>"
      : `array<${String(current[0])}>`;
  }
  if (current && typeof current === "object") return "object";
  return current ? String(current) : "unknown";
};

const addStateTouch = (
  fields: Map<string, StateFieldSummary>,
  key: unknown,
  typeHint: string,
  touch: StateFieldTouch
) => {
  if (typeof key !== "string" || !key.trim()) return;
  const normalizedKey = key.trim();
  const existing = fields.get(normalizedKey);

  if (existing) {
    if (existing.typeHint === "unknown" && typeHint !== "unknown") {
      existing.typeHint = typeHint;
    }
    existing.touches.push(touch);
    return;
  }

  fields.set(normalizedKey, {
    key: normalizedKey,
    typeHint: typeHint || "unknown",
    touches: [touch],
  });
};

const unsetMappingValue = (
  value: unknown,
  memoryKey: string
): { value: unknown; changed: boolean } => {
  if (Array.isArray(value)) {
    const nextValue = value.filter((item) => item !== memoryKey);

    return {
      value: nextValue,
      changed: nextValue.length !== value.length,
    };
  }

  if (value === memoryKey) {
    return { value: "", changed: true };
  }

  return { value, changed: false };
};

const unsetMappingReferences = <TValue,>(
  mapping: Record<string, TValue> | undefined,
  memoryKey: string
): { mapping: Record<string, TValue>; changed: boolean } => {
  const nextMapping = { ...(mapping || {}) };
  let changed = false;

  Object.entries(nextMapping).forEach(([field, value]) => {
    const result = unsetMappingValue(value, memoryKey);
    if (!result.changed) return;

    nextMapping[field] = result.value as TValue;
    changed = true;
  });

  return { mapping: nextMapping, changed };
};

const renameMappingValue = (
  value: unknown,
  oldMemoryKey: string,
  newMemoryKey: string
): { value: unknown; changed: boolean } => {
  if (Array.isArray(value)) {
    let changed = false;
    const nextValue = value.reduce<unknown[]>((result, item) => {
      const nextItem = item === oldMemoryKey ? newMemoryKey : item;

      if (nextItem !== item) {
        changed = true;
      }

      if (
        typeof nextItem !== "string" ||
        !result.includes(nextItem)
      ) {
        result.push(nextItem);
      }

      return result;
    }, []);

    return { value: nextValue, changed };
  }

  if (value === oldMemoryKey) {
    return { value: newMemoryKey, changed: true };
  }

  return { value, changed: false };
};

const renameMappingReferences = <TValue,>(
  mapping: Record<string, TValue> | undefined,
  oldMemoryKey: string,
  newMemoryKey: string
): { mapping: Record<string, TValue>; changed: boolean } => {
  const nextMapping = { ...(mapping || {}) };
  let changed = false;

  Object.entries(nextMapping).forEach(([field, value]) => {
    const result = renameMappingValue(value, oldMemoryKey, newMemoryKey);
    if (!result.changed) return;

    nextMapping[field] = result.value as TValue;
    changed = true;
  });

  return { mapping: nextMapping, changed };
};

const updateMemoryKeyMappingsFromNodes = <TNode extends Node>(
  nodes: TNode[],
  oldMemoryKey: string,
  newMemoryKey: string,
  mode: "rename" | "unset"
): TNode[] => {
  if (!oldMemoryKey || oldMemoryKey === newMemoryKey) return nodes;

  const updateReferences = <TValue,>(
    mapping: Record<string, TValue> | undefined
  ) =>
    mode === "rename"
      ? renameMappingReferences(mapping, oldMemoryKey, newMemoryKey)
      : unsetMappingReferences(mapping, oldMemoryKey);

  return nodes.map((node) => {
    let nextData = node.data;
    let changed = false;

    const applyDataUpdate = (updates: Record<string, unknown>) => {
      nextData = { ...nextData, ...updates };
      changed = true;
    };

    if (node.type === "trigger") {
      const result = updateReferences(
        nextData?.initialization_mapping as Record<string, string> | undefined
      );
      if (result.changed) {
        applyDataUpdate({ initialization_mapping: result.mapping });
      }
    }

    if (node.type === "tool" || node.type === "mcp_node" || node.type === "branch" || node.type === "response" || node.type === "interrupt" || node.type === "split_object" || node.type === "pack_object" || node.type === "constant_value" || node.type === "build_array" || node.type === "file_export") {
      const inputResult = updateReferences(
        nextData?.input_mapping as Record<
          string,
          NodeInputMappingValue
        > | undefined
      );
      if (inputResult.changed) {
        applyDataUpdate({ input_mapping: inputResult.mapping });
      }

      const outputResult = updateReferences(
        nextData?.output_mapping as Record<string, string> | undefined
      );
      if (outputResult.changed) {
        applyDataUpdate({ output_mapping: outputResult.mapping });
      }
    }

    return changed ? ({ ...node, data: nextData } as TNode) : node;
  });
};

const cleanMemoryKeyMappingsFromNodes = <TNode extends Node>(
  nodes: TNode[],
  memoryKeys: string[]
): TNode[] => {
  if (memoryKeys.length === 0) return nodes;

  return memoryKeys.reduce(
    (nextNodes, memoryKey) =>
      updateMemoryKeyMappingsFromNodes(nextNodes, memoryKey, "", "unset"),
    nodes
  );
};

const renameMemoryKeyMappingsFromNodes = <TNode extends Node>(
  nodes: TNode[],
  oldMemoryKey: string,
  newMemoryKey: string
): TNode[] => {
  return updateMemoryKeyMappingsFromNodes(
    nodes,
    oldMemoryKey,
    newMemoryKey,
    "rename"
  );
};

const inferConnectedPinFields = (
  nodes: Node[],
  dataConnections: CanvasDataConnection[]
): StateFieldSummary[] => {
  const fields = new Map<string, StateFieldSummary>();
  const nodeById = new Map(nodes.map(node => [node.id, node]));

  for (const connection of dataConnections) {
    const source = nodeById.get(connection.source);
    const target = nodeById.get(connection.target);
    const sourcePin = parseDataPin(connection.sourceHandle);
    const targetPin = parseDataPin(connection.targetHandle);
    if (!source || !target || !sourcePin || !targetPin) continue;

    const tool = getNodeToolDefinition(source);
    const typeHint = source.type === "trigger"
      ? getSchemaTypeAtPath(source.data.expected_payload, sourcePin.key)
      : source.type === "tool"
        ? getSchemaTypeAtPath(tool?.output_schema, sourcePin.key)
        : source.type === "mcp_node"
          ? "object"
          : source.type === "interrupt"
            ? "string"
            : source.type === "split_object"
              ? getSchemaTypeAtPath(source.data.properties, sourcePin.key)
              : source.type === "pack_object"
                ? "object"
              : source.type === "build_array"
                ? `${source.data.item_type ?? "unknown"}[]`
                : source.type === "constant_value"
                  ? String(source.data.value_type ?? "string")
                  : "unknown";
    const sourceLabel = String(source.data?.label || source.id);
    const key = `${sourceLabel}.${sourcePin.key}`;

    addStateTouch(fields, key, typeHint, {
      nodeId: source.id,
      nodeLabel: sourceLabel,
      nodeType: source.type || "node",
      direction: "writes",
      localField: sourcePin.key,
    });
    addStateTouch(fields, key, typeHint, {
      nodeId: target.id,
      nodeLabel: String(target.data?.label || target.id),
      nodeType: target.type || "node",
      direction: "reads",
      localField: targetPin.key,
    });
  }

  return Array.from(fields.values()).sort((a, b) => a.key.localeCompare(b.key));
};

const stateFieldSummariesToSchema = (
  fields: StateFieldSummary[]
): Record<string, string> =>
  fields.reduce<Record<string, string>>((schema, field) => {
    schema[field.key] = field.typeHint;
    return schema;
  }, {});

const isPersistedNodeChange = (change: NodeChange<ManifestNode>) => {
  if (change.type === "remove") return true;
  if (change.type === "position") {
    return "position" in change && Boolean(change.position);
  }
  return false;
};

const isPersistedEdgeChange = (change: EdgeChange) => change.type === "remove";

const stripTransientNodeState = (node: ManifestNode): ManifestNode => {
  const rest = { ...(node as ManifestNode & {
    selected?: boolean;
    dragging?: boolean;
  }) };
  delete rest.selected;
  delete rest.dragging;

  const data = { ...(rest.data as ManifestNode["data"] & {
    active?: boolean;
    inspectorSelected?: boolean;
    connectionDropTarget?: boolean;
  }) };
  delete data.active;
  delete data.inspectorSelected;
  delete data.connectionDropTarget;

  return {
    ...rest,
    data,
  } as ManifestNode;
};

const stripTransientEdgeState = (edge: OrchestrationConfig["edges"][number]) => {
  const rest = { ...(edge as OrchestrationConfig["edges"][number] & {
    selected?: boolean;
  }) };
  delete rest.selected;

  // Hover styles are transient, including edges changed through React Flow's
  // internal store.
  delete rest.animated;
  if (rest.style) {
    rest.style = { ...rest.style };
    delete rest.style.stroke;
    delete rest.style.opacity;
  }
  return rest;
};

const normalizeCanvasDataForPersistence = (
  data: OrchestrationConfig
): OrchestrationConfig => {
  const dataConnections = activeDataConnections(data);
  const buildArrayInputNames = new Map<string, string>();
  for (const connection of dataConnections) {
    const target = data.nodes.find(node => node.id === connection.target);
    const sourcePin = parseDataPin(connection.sourceHandle);
    const targetPin = parseDataPin(connection.targetHandle);
    if (
      target?.type === "build_array" &&
      sourcePin &&
      targetPin?.field === "input_mapping"
    ) {
      buildArrayInputNames.set(
        `${target.id}\u0000${targetPin.key}`,
        sourcePin.key,
      );
    }
  }
  return {
    nodes: Array.isArray(data.nodes)
      ? data.nodes.map(node => {
          const normalized = stripTransientNodeState(node);
          if (normalized.type !== "build_array") return normalized;
          const items = (normalized.data.items ?? []).flatMap(item => {
            const connectedName = buildArrayInputNames.get(`${normalized.id}\u0000${item.id}`);
            return connectedName
              ? [{ ...item, name: item.name || connectedName }]
              : [];
          });
          return {
            ...normalized,
            data: {
              ...normalized.data,
              items,
              ...(items.length === 0 ? { item_type: undefined, output_mapping: {} } : {}),
            },
          };
        })
      : [],
    edges: Array.isArray(data.edges)
      ? data.edges.filter(edge => !isDataWire(edge.id)).map(stripTransientEdgeState)
      : [],
    viewport: data.viewport ?? DEFAULT_CANVAS_VIEWPORT,
    editor: { dataConnections },
  };
};

const CanvasEditor = forwardRef<
  OrchestrationCanvasRef,
  OrchestrationCanvasProps
>((props, ref) => {
  const startingCanvasData = props.initialData
    ? normalizeCanvasDataForPersistence(props.initialData)
    : null;
  const startingNodes = startingCanvasData?.nodes || [];
  const startingEdges = startingCanvasData?.edges || [];
  const serversList = useMemo(
    () => props.availableServers || [],
    [props.availableServers]
  );
  const isReadOnly = !!props.readOnly; // Extracted
  const onChange = props.onChange;
  const onInferredStateSchemaChange = props.onInferredStateSchemaChange;
  const onInputMappingValidityChange = props.onInputMappingValidityChange;
  const onInputMappingValidationPendingChange =
    props.onInputMappingValidationPendingChange;
  const pendingCanvasChangeRef = useRef(false);
  const invalidInputMappingKeysRef = useRef(new Set<string>());
  const persistedInputMappingIssueKeysRef = useRef(new Set<string>());
  const lastHydratedCanvasSignatureRef = useRef<string | null>(null);
  const hasFitInitialViewportRef = useRef(false);
  const pendingDropCollisionNodeIdsRef = useRef<Set<string>>(new Set());
  const pendingRightAnchoredNodeXRef = useRef<Map<string, number>>(new Map());

  const [nodes, setNodes, onNodesChange] = useNodesState(startingNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(startingEdges);
  const [editorMetadata, setEditorMetadata] = useState(startingCanvasData?.editor);
  const historyRef = useRef(new GraphHistory(graphSnapshot({ nodes: startingNodes, edges: startingEdges, editor: startingCanvasData?.editor })));
  const [, refreshHistory] = useState(0);
  const restoringHistoryRef = useRef(false);
  const editGroupRef = useRef<string | undefined>(undefined);
  const clipboardRef = useRef<GraphSnapshot | null>(null);
  const pasteCountRef = useRef(0);
  const canvasRootRef = useRef<HTMLDivElement>(null);
  const connectionStartRef = useRef<ConnectionStartState | null>(null);
  const suppressNextPaneClickRef = useRef(false);
  const suppressNextContextMenuRef = useRef(false);
  const [actionMenu, setActionMenu] = useState<ActionMenuState | null>(null);
  const [nodeMenu, setNodeMenu] = useState<{ x: number; y: number; nodeId: string; nodeIds: Set<string> } | null>(null);
  const [pinMenu, setPinMenu] = useState<{
    x: number; y: number; nodeId: string; direction: "input" | "output"; handleId: string | null;
  } | null>(null);
  const [renamingNodeId, setRenamingNodeId] = useState<string | null>(null);
  const [outputEditor, setOutputEditor] = useState<{ nodeId: string; key: string } | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  useEffect(() => {
    // Window capture runs before the action menu's document listener, clearing any
    // stale suppression before an outside right press marks the current one.
    const resetContextMenuSuppression = () => {
      suppressNextContextMenuRef.current = false;
    };
    const handleContextMenu = (event: MouseEvent) => {
      if (!suppressNextContextMenuRef.current) return;
      suppressNextContextMenuRef.current = false;
      event.preventDefault();
      event.stopPropagation();
    };

    window.addEventListener("pointerdown", resetContextMenuSuppression, true);
    document.addEventListener("contextmenu", handleContextMenu, true);
    return () => {
      window.removeEventListener("pointerdown", resetContextMenuSuppression, true);
      document.removeEventListener("contextmenu", handleContextMenu, true);
    };
  }, []);
  const nodesInitialized = useNodesInitialized();
  const { screenToFlowPosition, toObject, setViewport, fitView, deleteElements } =
    useReactFlow();

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const isFullScreen = false;
  const [connectionDrag, setConnectionDrag] =
    useState<ConnectionDragState | null>(null);
  const [connectionDropTargetId, setConnectionDropTargetId] = useState<
    string | null
  >(null);

  const [mcpToolsCache, setMcpToolsCache] = useState<
    Record<string, McpToolDefinition[]>
  >(props.capturedMcpTools ?? {});
  const [failedMcpToolLoadServerIds, setFailedMcpToolLoadServerIds] = useState<
    Set<string>
  >(() => new Set());
  const [isLoadingMcp, setIsLoadingMcp] = useState(false);

  const { x, y, zoom } = useViewport();
  const { addToast } = useToast();
  const router = useRouter();
  const { currentProject } = useProject();
  const queueCanvasChange = useCallback(() => {
    if (isReadOnly) return;
    pendingCanvasChangeRef.current = true;
  }, [isReadOnly]);
  const removeDataWire = useCallback((id: string) => {
    if (isReadOnly) return;
    const next = disconnectDataWire({ nodes, edges, editor: editorMetadata }, id);
    queueCanvasChange();
    setNodes(next.nodes);
    setEditorMetadata(next.editor);
    setSelectedEdgeId(null);
  }, [isReadOnly, nodes, edges, editorMetadata, queueCanvasChange, setNodes]);
  const reportInputMappingValidity = useCallback(
    (
      mappingKey: string,
      isValid: boolean,
      details?: InputMappingValidationDetails
    ) => {
      if (isValid) {
        invalidInputMappingKeysRef.current.delete(mappingKey);
      } else {
        invalidInputMappingKeysRef.current.add(mappingKey);
      }
      onInputMappingValidityChange?.(mappingKey, isValid, details);
    },
    [onInputMappingValidityChange]
  );
  const clearNodeInputMappingValidity = useCallback(
    (nodeId: string) => {
      Array.from(invalidInputMappingKeysRef.current)
        .filter((mappingKey) => mappingKey.split(":")[1] === nodeId)
        .forEach((mappingKey) => {
          reportInputMappingValidity(mappingKey, true);
        });
    },
    [reportInputMappingValidity]
  );

  useEffect(() => {
    const nodeIds = new Set(nodes.map((node) => node.id));
    Array.from(invalidInputMappingKeysRef.current)
      .filter((mappingKey) => !nodeIds.has(mappingKey.split(":")[1]))
      .forEach((mappingKey) => {
        reportInputMappingValidity(mappingKey, true);
      });
  }, [nodes, reportInputMappingValidity]);

  const createCanvasNode = useCallback((
    draft: PendingCanvasNodeDraft,
    label: string,
    rightAnchorX?: number,
  ) => {
    const id = getId(draft.type);
    const positionedDraft = rightAnchorX === undefined
      ? draft
      : {
          ...draft,
          position: {
            ...draft.position,
            x: rightAnchorX - DEFAULT_NODE_WIDTH,
          },
        };
    const newNode = buildCanvasNode(id, positionedDraft, label);

    pendingDropCollisionNodeIdsRef.current.add(newNode.id);
    if (rightAnchorX !== undefined) {
      pendingRightAnchoredNodeXRef.current.set(newNode.id, rightAnchorX);
    }
    queueCanvasChange();
    setNodes((nds) => {
      const nextNodes = nds.concat(newNode);
      const resolvedNodes = resolveMovedNodeCollisions(
        nextNodes,
        new Set([newNode.id])
      ).nodes;
      return applyMcpHeaderInputsToTriggerNodes(resolvedNodes, serversList).nodes;
    });
    return newNode;
  }, [
    queueCanvasChange,
    serversList,
    setNodes,
  ]);

  const inferredStateFields = useMemo(() => {
    return inferConnectedPinFields(
      nodes,
      activeDataConnections({ nodes, edges, editor: editorMetadata })
    );
  }, [editorMetadata, edges, nodes]);
  const inferredStateSchema = useMemo(
    () => stateFieldSummariesToSchema(inferredStateFields),
    [inferredStateFields]
  );

  useEffect(() => {
    onInferredStateSchemaChange?.(inferredStateSchema);
  }, [inferredStateSchema, onInferredStateSchemaChange]);

  useImperativeHandle(ref, () => ({
    getCanvasData: () =>
      normalizeCanvasDataForPersistence({ nodes, edges, viewport: toObject().viewport, editor: editorMetadata }),
    getInferredStateSchema: () => inferredStateSchema,
    getDataConnectionValidationIssues: () =>
      dataConnectionValidationMessages,
    getUnconnectedRequiredInputs: () =>
      getUnconnectedRequiredInputs({ nodes, edges, editor: editorMetadata }, getPins),
    areRequiredInputDefinitionsAvailable: () =>
      !nodes.some(node => node.type === "trigger") ||
      getExecutionTopology(nodes, edges).nodes.every(node => {
        if (node.type === "tool") return Boolean(getNodeToolDefinition(node));
        if (node.type === "mcp_node") return !!mcpToolsCache[String(node.data.serverId)]?.some(tool => tool.name === node.data.toolName);
        return true;
      }),
    getInputMappingValidationIssues: () => [
      ...persistedInputMappingIssues.values(),
    ],
    isInputMappingValidationPending: () => isInputMappingValidationPending,
    clearSelection: () => {
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      props.onSelectionChange?.(false);
    },
  }));

  useEffect(() => {
    if (props.activeNodeId !== undefined) {
      setNodes((nds) =>
        nds.map((n) => ({
          ...n,
          data: { ...n.data, active: n.id === props.activeNodeId },
        }))
      );
    }
  }, [props.activeNodeId, setNodes]);

  useEffect(() => {
    setNodes((nds) =>
      nds.map((node) => {
        const isInspectorSelected = node.id === selectedNodeId;
        if (node.data.inspectorSelected === isInspectorSelected) {
          return node;
        }

        return {
          ...node,
          data: {
            ...node.data,
            inspectorSelected: isInspectorSelected,
          },
        };
      })
    );
  }, [selectedNodeId, setNodes]);

  useEffect(() => {
    const initialViewport = props.initialData?.viewport;
    if (
      props.fitViewOnMount ||
      (initialViewport && !isDefaultCanvasViewport(initialViewport))
    ) {
      if (props.fitViewOnMount) {
        return;
      }
      if (initialViewport) {
        setViewport(initialViewport);
      }
    }
  }, [props.fitViewOnMount, props.initialData, setViewport]);

  useEffect(() => {
    if (
      hasFitInitialViewportRef.current ||
      !props.initialData ||
      nodes.length === 0 ||
      !nodesInitialized ||
      (!props.fitViewOnMount &&
        !isDefaultCanvasViewport(props.initialData.viewport))
    ) {
      return;
    }

    hasFitInitialViewportRef.current = true;
    const frame = window.requestAnimationFrame(() => {
      void fitView(
        props.fitViewMaxZoom !== undefined
          ? { maxZoom: props.fitViewMaxZoom }
          : undefined
      );
    });

    return () => window.cancelAnimationFrame(frame);
  }, [
    fitView,
    nodes.length,
    nodesInitialized,
    props.fitViewMaxZoom,
    props.fitViewOnMount,
    props.initialData,
  ]);

  useEffect(() => {
    if (!props.initialData) {
      return;
    }

    const normalizedData = normalizeCanvasDataForPersistence(props.initialData);
    const normalizedNodes = normalizedData.nodes;
    const normalizedEdges = normalizedData.edges;
    const signature = JSON.stringify({
      nodes: normalizedNodes,
      edges: normalizedEdges,
      viewport: normalizedData.viewport,
    });

    if (lastHydratedCanvasSignatureRef.current === signature) {
      return;
    }

    const hasLocalCanvasState = nodes.length > 0 || edges.length > 0;
    if (
      hasLocalCanvasState &&
      lastHydratedCanvasSignatureRef.current !== null
    ) {
      return;
    }

    lastHydratedCanvasSignatureRef.current = signature;
    setNodes(normalizedNodes);
    setEdges(normalizedEdges);
    setEditorMetadata(normalizedData.editor);
    historyRef.current = new GraphHistory(graphSnapshot(normalizedData));
  }, [edges.length, nodes.length, props.initialData, setEdges, setNodes]);

  useEffect(() => {
    if (isReadOnly) return;

    const currentGraph = { nodes, edges, editor: editorMetadata };
    const compatibleGraph = disconnectIncompatibleDataWires(
      currentGraph,
      (node, handle) =>
        resolveDataPinType(node, handle, mcpToolsCache),
    );
    let changed = false;
    const normalizedNodes = compatibleGraph.nodes.map((node) => {
        if (node.type === "tool") {
          const tool = getNodeToolDefinition(node);
          if (!tool) return node;

          const currentOutputMapping = (node.data?.output_mapping ||
            {}) as Record<string, string>;
          const nextOutputMapping = { ...currentOutputMapping };
          const toolOutputKeys = Object.keys(tool.output_schema || {});
          let nodeChanged = false;

          // Remove outputs that no longer exist in the tool schema
          Object.keys(nextOutputMapping).forEach((outputKey) => {
            if (!toolOutputKeys.includes(outputKey)) {
              delete nextOutputMapping[outputKey];
              nodeChanged = true;
            }
          });

          // Add new outputs from the tool schema
          toolOutputKeys.forEach((outputKey) => {
            if (!nextOutputMapping[outputKey]) {
              nextOutputMapping[outputKey] = outputKey;
              nodeChanged = true;
            }
          });

          const currentInputMapping = (node.data?.input_mapping ||
            {}) as Record<string, NodeInputMappingValue>;
          const nextInputMapping = { ...currentInputMapping };
          const toolInputKeys = Object.keys(tool.input_schema || {});

          // Remove inputs that no longer exist in the tool schema
          Object.keys(nextInputMapping).forEach((inputKey) => {
            if (!toolInputKeys.includes(inputKey)) {
              delete nextInputMapping[inputKey];
              nodeChanged = true;
            }
          });

          if (nodeChanged) {
            changed = true;
            return {
              ...node,
              data: {
                ...node.data,
                output_mapping: nextOutputMapping,
                input_mapping: nextInputMapping,
              },
            };
          }

          return node;
        }

        if (node.type === "mcp_node") {
          const currentMapping = (node.data?.output_mapping || {}) as Record<
            string,
            string
          >;
          const toolDefinition = mcpToolsCache[String(node.data.serverId)]?.find(
            (tool) => tool.name === node.data.toolName
          );
          const inputSchema = toolDefinition && getMcpInputSchema(toolDefinition);
          const nextInputMapping = { ...node.data.input_mapping };
          let inputsChanged = false;
          // Keep saved bindings until the selected action's schema is available.
          if (inputSchema) {
            const inputKeys = new Set(Object.keys(inputSchema.properties || {}));
            Object.keys(nextInputMapping).forEach((inputKey) => {
              if (!inputKeys.has(inputKey)) {
                delete nextInputMapping[inputKey];
                inputsChanged = true;
              }
            });
          }
          if (currentMapping.mcp_response && !inputsChanged) return node;

          changed = true;
          if (inputsChanged) queueCanvasChange();
          return {
            ...node,
            data: {
              ...node.data,
              input_mapping: inputsChanged ? nextInputMapping : node.data.input_mapping,
              output_mapping: {
                ...currentMapping,
                mcp_response: currentMapping.mcp_response || "mcp_response",
              },
            },
          };
        }

        if (node.type === "interrupt") {
          const currentMapping = (node.data?.output_mapping || {}) as Record<
            string,
            string
          >;
          const memoryKey = getInterruptMemoryKey(node.data?.label, node.id);
          if (currentMapping.human_input === memoryKey) return node;

          changed = true;
          return {
            ...node,
            data: {
              ...node.data,
              output_mapping: {
                ...currentMapping,
                human_input: memoryKey,
              },
            },
          };
        }

        return node;
    });
    const withMcpHeaderInputs = applyMcpHeaderInputsToTriggerNodes(
      normalizedNodes,
      serversList
    );
    const revalidatedGraph = repopulateConnectedObjectSplits(
      { ...compatibleGraph, nodes: withMcpHeaderInputs.nodes },
      withMcpHeaderInputs.nodes.flatMap(node =>
        node.type === "tool" || node.type === "mcp_node" || node.type === "pack_object" || node.type === "constant_value" ? [node.id] : []
      ),
      (source, sourceKey) =>
        resolveSplitSourceProperties(
          source,
          sourceKey,
          mcpToolsCache,
        ),
    );
    const objectSplitsChanged = revalidatedGraph.nodes !== withMcpHeaderInputs.nodes;
    const dataConnectionsChanged = revalidatedGraph.editor !== editorMetadata;
    if (
      !changed &&
      !withMcpHeaderInputs.changed &&
      !objectSplitsChanged &&
      !dataConnectionsChanged
    ) {
      return;
    }

    if (dataConnectionsChanged || objectSplitsChanged) queueCanvasChange();
    setNodes(revalidatedGraph.nodes);
    if (dataConnectionsChanged) setEditorMetadata(revalidatedGraph.editor);
  }, [
    edges,
    editorMetadata,
    isReadOnly,
    mcpToolsCache,
    nodes,
    queueCanvasChange,
    serversList,
    setNodes,
  ]);

  useEffect(() => {
    if (!pendingCanvasChangeRef.current || isReadOnly) return;

    pendingCanvasChangeRef.current = false;
    const next = normalizeCanvasDataForPersistence({ nodes, edges, editor: editorMetadata, viewport: { x, y, zoom } });
    if (!restoringHistoryRef.current) historyRef.current.commit(next, editGroupRef.current);
    restoringHistoryRef.current = false;
    refreshHistory(version => version + 1);
    onChange?.(next);
  }, [edges, editorMetadata, isReadOnly, nodes, onChange, x, y, zoom]);

  useEffect(() => {
    const pendingIds = pendingDropCollisionNodeIdsRef.current;
    if (isReadOnly || !nodesInitialized || pendingIds.size === 0) return;

    const unresolvedIds = new Set(
      Array.from(pendingIds).filter((nodeId) =>
        nodes.some((node) => node.id === nodeId)
      )
    );

    if (unresolvedIds.size === 0) {
      pendingDropCollisionNodeIdsRef.current = new Set();
      pendingRightAnchoredNodeXRef.current = new Map();
      return;
    }

    const unresolvedNodes = nodes.filter((node) => unresolvedIds.has(node.id));
    if (unresolvedNodes.some((node) => !hasMeasuredNodeBounds(node))) {
      return;
    }

    const rightAnchors = pendingRightAnchoredNodeXRef.current;
    pendingDropCollisionNodeIdsRef.current = new Set();
    pendingRightAnchoredNodeXRef.current = new Map();
    setNodes((nds) => {
      let aligned = false;
      const alignedNodes = nds.map((node) => {
        const rightAnchorX = rightAnchors.get(node.id);
        const measuredNode = node as CanvasNodeBounds;
        const width = measuredNode.measured?.width ?? measuredNode.width;
        if (rightAnchorX === undefined || width === undefined) return node;

        const x = rightAnchorX - width;
        if (node.position.x === x) return node;
        aligned = true;
        return { ...node, position: { ...node.position, x } };
      });
      const result = resolveMovedNodeCollisions(alignedNodes, unresolvedIds);
      if (!aligned && !result.changed) return nds;

      queueCanvasChange();
      return result.nodes;
    });
  }, [isReadOnly, nodes, nodesInitialized, queueCanvasChange, setNodes]);

  const selectedMcpServerIdsKey = JSON.stringify(
    [...new Set([...getSelectedMcpServerIds(selectedNodeId, nodes, edges), ...nodes.flatMap(node => node.type === "mcp_node" && node.data.serverId ? [node.data.serverId] : [])])]
  );

  useEffect(() => {
    if (props.capturedMcpTools) return;
    const selectedMcpServerIds = JSON.parse(
      selectedMcpServerIdsKey
    ) as string[];
    const missingServerIds = selectedMcpServerIds.filter(
      (serverId) =>
        !mcpToolsCache[serverId] && !failedMcpToolLoadServerIds.has(serverId)
    );
    if (missingServerIds.length === 0) {
      setIsLoadingMcp(false);
      return;
    }
    let cancelled = false;

    const loadTools = async () => {
      setIsLoadingMcp(true);
      try {
        const results = await Promise.all(
          missingServerIds.map(async (serverId) => {
            try {
              const serverConfig = serversList.find((s) => s.id === serverId);
              if (!serverConfig) {
                return {
                  serverId,
                  error: "MCP server configuration is unavailable.",
                };
              }

              const response = await fetch(
                `/api/mcp-servers/${serverId}/tools?projectId=${serverConfig.project_id}`
              );
              const result = (await response.json()) as {
                error?: string;
                tools?: McpToolDefinition[];
              };
              return response.ok && result.tools
                ? { serverId, tools: result.tools }
                : {
                    serverId,
                    error: result.error || "Unknown error",
                  };
            } catch (error) {
              return {
                serverId,
                error: error instanceof Error ? error.message : String(error),
              };
            }
          })
        );
        if (cancelled) return;

        setMcpToolsCache((previous) => {
          const next = { ...previous };
          let changed = false;
          results.forEach((result) => {
            if (result.tools) {
              next[result.serverId] = result.tools;
              changed = true;
            }
          });
          return changed ? next : previous;
        });
        setFailedMcpToolLoadServerIds((previous) => {
          const next = new Set(previous);
          results.forEach((result) => {
            if (result.error) {
              next.add(result.serverId);
            } else {
              next.delete(result.serverId);
            }
          });
          if (
            next.size === previous.size &&
            Array.from(next).every((serverId) => previous.has(serverId))
          ) {
            return previous;
          }
          return next;
        });
        results.forEach((result) => {
          if (result.error) {
            addToast(`Failed to load server tools: ${result.error}`, "error");
          }
        });
      } catch (err) {
        if (!cancelled) {
          console.error("Failed to load MCP tools", err);
          addToast("Connection to MCP server failed.", "error");
        }
      } finally {
        if (!cancelled) {
          setIsLoadingMcp(false);
        }
      }
    };

    void loadTools();

    return () => {
      cancelled = true;
    };
  }, [
    props.capturedMcpTools,
    selectedMcpServerIdsKey,
    mcpToolsCache,
    failedMcpToolLoadServerIds,
    addToast,
    serversList,
  ]);

  const activeNodeIds = useMemo(() => new Set(
    nodes.some(node => node.type === "trigger")
      ? getExecutionTopology(nodes, edges).nodes.map(node => node.id)
      : []
  ), [nodes, edges]);

  const isInputMappingValidationPending = useMemo(
    () =>
      nodes.some((node) => {
        if (
          !activeNodeIds.has(node.id) ||
          node.type !== "mcp_node" ||
          typeof node.data.serverId !== "string" ||
          typeof node.data.toolName !== "string" ||
          !node.data.toolName
        ) {
          return false;
        }
        const inputMapping = (node.data.input_mapping || {}) as Record<
          string,
          NodeInputMappingValue
        >;
        return (
          Object.values(inputMapping).some(hasConstantInputBinding) &&
          !(node.data.serverId in mcpToolsCache)
        );
      }),
    [activeNodeIds, mcpToolsCache, nodes]
  );

  useEffect(() => {
    onInputMappingValidationPendingChange?.(
      isInputMappingValidationPending
    );
  }, [
    isInputMappingValidationPending,
    onInputMappingValidationPendingChange,
  ]);

  const persistedInputMappingIssues = useMemo(() => {
    const issues = new Map<string, InputMappingValidationDetails>();

    nodes.forEach((node) => {
      if (!activeNodeIds.has(node.id)) return;
      if (node.type !== "tool" && node.type !== "mcp_node") return;

      const inputMapping = (node.data.input_mapping || {}) as Record<
        string,
        NodeInputMappingValue
      >;
      const constantEntries = Object.entries(inputMapping).filter(
        ([, mapping]) => hasConstantInputBinding(mapping)
      );
      if (constantEntries.length === 0) return;

      const nodeLabel = String(node.data.label || node.id);
      if (node.type === "tool") {
        const tool = getNodeToolDefinition(node);
        if (!tool) return;

        constantEntries.forEach(([inputKey, mapping]) => {
          if (!(inputKey in tool.input_schema)) return;
          if (
            isInputMappingCompatible(
              mapping,
              getToolInputTypeDescriptor(tool.input_schema[inputKey])
            )
          ) {
            return;
          }
          issues.set(`persisted:${node.id}:${inputKey}`, {
            nodeId: node.id,
            nodeLabel,
            inputKey,
          });
        });
        return;
      }

      const serverId =
        typeof node.data.serverId === "string" ? node.data.serverId : "";
      const toolName =
        typeof node.data.toolName === "string" ? node.data.toolName : "";
      if (!serverId || !toolName) return;
      const serverTools = mcpToolsCache[serverId];
      if (!serverTools) return;
      const toolDefinition = serverTools.find(
        (candidate) => candidate.name === toolName
      );
      const properties = toolDefinition
        ? getMcpInputSchema(toolDefinition)?.properties || {}
        : null;

      constantEntries.forEach(([inputKey, mapping]) => {
        if (
          properties &&
          inputKey in properties &&
          isInputMappingCompatible(
            mapping,
            getMcpInputTypeDescriptor(properties[inputKey])
          )
        ) {
          return;
        }
        issues.set(`persisted:${node.id}:${inputKey}`, {
          nodeId: node.id,
          nodeLabel,
          inputKey,
        });
      });
    });

    return issues;
  }, [activeNodeIds, mcpToolsCache, nodes]);

  useEffect(() => {
    persistedInputMappingIssueKeysRef.current.forEach((mappingKey) => {
      if (!persistedInputMappingIssues.has(mappingKey)) {
        reportInputMappingValidity(mappingKey, true);
      }
    });
    persistedInputMappingIssues.forEach((details, mappingKey) => {
      reportInputMappingValidity(mappingKey, false, details);
    });
    persistedInputMappingIssueKeysRef.current = new Set(
      persistedInputMappingIssues.keys()
    );
  }, [persistedInputMappingIssues, reportInputMappingValidity]);

  const addWorkflowConnection = useCallback(
    (params: Connection) => {
      if (isReadOnly) return;
      const { source, target } = params;
      const sourceNode = nodes.find((n) => n.id === source);
      const targetNode = nodes.find((n) => n.id === target);

      if ([sourceNode?.type, targetNode?.type].some(type =>
        ["split_object", "pack_object", "constant_value", "build_array", "file_export"].includes(type ?? "")
      )) {
        addToast("Utility nodes have data pins only.", "error");
        return;
      }
      if (sourceNode?.type === "response") {
        addToast(
          "Response nodes are terminal and cannot have outgoing connections.",
          "error"
        );
        return;
      }
      if (targetNode?.type === "trigger") {
        addToast(
          "Trigger nodes are entry points and cannot receive incoming connections.",
          "error"
        );
        return;
      }
      queueCanvasChange();
      setEdges((eds) => {
        const conflictingIds = new Set(
          getConflictingExecutionEdgeIds(eds, params)
        );
        return addEdge(
          {
            ...params,
            type: "shiftEdge",
            animated: true,
            style: { strokeWidth: 2 },
            data: { shift: 0 },
          },
          eds.filter(edge => !conflictingIds.has(edge.id))
        );
      });
    },
    [nodes, setEdges, addToast, isReadOnly, queueCanvasChange]
  );

  const onConnectStart = useCallback(
    (event: MouseEvent | TouchEvent, params: OnConnectStartParams) => {
      connectionStartRef.current = null;
      if (
        isReadOnly ||
        !params.nodeId ||
        (params.handleType !== "source" && params.handleType !== "target")
      ) {
        return;
      }

      const isData = isDataPin(params.handleId);
      const eventTarget = event.target;
      connectionStartRef.current = {
        nodeId: params.nodeId,
        handleId: params.handleId,
        handleType: params.handleType,
        isData,
        handleElement: eventTarget instanceof Element
          ? eventTarget.closest<HTMLElement>(".react-flow__handle")
          : null,
        initialPoint: getEventClientPoint(event),
      };
      if (isData) {
        setConnectionDrag(null);
        setConnectionDropTargetId(null);
        return;
      }
      setConnectionDrag({
        nodeId: params.nodeId,
        handleType: params.handleType,
      });
      setConnectionDropTargetId(null);
    },
    [isReadOnly]
  );

  const updateConnectionDropTarget = useCallback(
    (event: MouseEvent | TouchEvent) => {
      if (!connectionDrag) return;

      const droppedNodeId = getNodeIdAtEventPoint(event);
      const droppedNode = droppedNodeId
        ? nodes.find((node) => node.id === droppedNodeId)
        : undefined;
      const nextDropTargetId = isBodyDropConnectionAllowed(
        connectionDrag,
        droppedNode
      )
        ? droppedNodeId
        : null;

      setConnectionDropTargetId((current) =>
        current === nextDropTargetId ? current : nextDropTargetId
      );
    },
    [connectionDrag, nodes]
  );

  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, connectionState: FinalConnectionState) => {
      const connectionStart = connectionStartRef.current;
      connectionStartRef.current = null;
      setConnectionDrag(null);
      setConnectionDropTargetId(null);

      if (
        isReadOnly ||
        connectionState.isValid === true ||
        !connectionStart
      ) {
        return;
      }

      const dropPoint = getEventClientPoint(event);
      const droppedHandle = document.elementFromPoint(dropPoint.x, dropPoint.y)?.closest("[data-handleid]")?.getAttribute("data-handleid");
      const droppedNodeId = getNodeIdAtEventPoint(event);
      if (!droppedNodeId) {
        const point = getEventClientPoint(event);
        const bounds = canvasRootRef.current?.getBoundingClientRect();
        if (bounds && point.x >= bounds.left && point.x <= bounds.right && point.y >= bounds.top && point.y <= bounds.bottom) {
          suppressNextPaneClickRef.current = true;
          window.setTimeout(() => { suppressNextPaneClickRef.current = false; }, 100);
          const handleBounds = connectionStart.handleElement?.getBoundingClientRect();
          const fromPoint = handleBounds
            ? { x: handleBounds.left + handleBounds.width / 2, y: handleBounds.top + handleBounds.height / 2 }
            : connectionStart.initialPoint;
          const createdNodeAnchor = connectionStart.handleType === "target"
            ? "top-right"
            : "top-left";
          setActionMenu({
            ...getActionMenuAnchor(
              point,
              bounds,
              createdNodeAnchor === "top-right" ? "right" : "left",
            ),
            position: screenToFlowPosition(point),
            createdNodeAnchor,
            connection: connectionStart.isData
              ? undefined
              : {
                  nodeId: connectionStart.nodeId,
                  type: connectionStart.handleType,
                  handleId: connectionStart.handleId,
                },
            connectionPreview: {
              fromNodeId: connectionStart.nodeId,
              fromHandleId: connectionStart.handleId,
              from: { x: fromPoint.x - bounds.left, y: fromPoint.y - bounds.top },
              to: { x: point.x - bounds.left, y: point.y - bounds.top },
              fromPosition: connectionState.fromPosition ?? (connectionStart.handleType === "source" ? Position.Right : Position.Left),
              toPosition: connectionStart.handleType === "source" ? Position.Left : Position.Right,
            },
          });
        }
        return;
      }
      if (connectionStart.isData || isDataPin(droppedHandle)) {
        return;
      }
      if (droppedNodeId === connectionStart.nodeId) {
        return;
      }

      if (connectionStart.handleType === "source") {
        addWorkflowConnection({
          source: connectionStart.nodeId,
          target: droppedNodeId,
          sourceHandle: connectionStart.handleId,
          targetHandle: null,
        });
      } else {
        addWorkflowConnection({
          source: droppedNodeId,
          target: connectionStart.nodeId,
          sourceHandle: null,
          targetHandle: connectionStart.handleId,
        });
      }
    },
    [addWorkflowConnection, isReadOnly, screenToFlowPosition]
  );

  const onNodeDragStart = useCallback<OnNodeDrag<ManifestNode>>(
    (_event, _node, currentNodes) => {
      if (isReadOnly) return;
      const draggedNodeIds = new Set(currentNodes.map((n) => n.id));
      setEdges((eds) =>
        eds.map((edge) => {
          if (
            draggedNodeIds.has(edge.source) ||
            draggedNodeIds.has(edge.target)
          ) {
            if (edge.data?.shift !== 0)
              return { ...edge, data: { ...edge.data, shift: 0 } };
          }
          return edge;
        })
      );
    },
    [setEdges, isReadOnly]
  );

  const deleteSelected = () => {
    if (isReadOnly) return;
    void deleteElements({
      nodes: selectedNodeId ? [{ id: selectedNodeId }] : [],
      edges: selectedEdgeId ? [{ id: selectedEdgeId }] : [],
    });
  };

  const renderedNodes = useMemo(
    () =>
      nodes.map((node) => {
        const isConnectionDropTarget = node.id === connectionDropTargetId;
        if (node.data.connectionDropTarget === isConnectionDropTarget) {
          return node;
        }

        return {
          ...node,
          data: {
            ...node.data,
            connectionDropTarget: isConnectionDropTarget,
          },
        };
      }),
    [connectionDropTargetId, nodes]
  );

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);

  const selectedConstantData = selectedNode?.type === "constant_value" ? {
    ...selectedNode.data,
    value_type: selectedNode.data.value_type ?? "string",
    value: selectedNode.data.value ?? "",
  } : null;
  const selectedBuildArrayData = selectedNode?.type === "build_array" ? {
    ...selectedNode.data,
    items: selectedNode.data.items ?? [],
  } : null;
  const selectedBranchData = selectedNode?.type === "branch"
    ? {
        ...selectedNode.data,
        inputs: selectedNode.data.inputs ?? [],
        routes: selectedNode.data.routes ?? [],
      }
    : null;
  const selectedTriggerCustomMcpHeaders =
    selectedNode?.type === "trigger" &&
    Array.isArray(selectedNode.data.custom_mcp_headers)
      ? (selectedNode.data.custom_mcp_headers as McpHeaderInput[]).filter(
          (header) => typeof header.key === "string" && header.key.trim()
        )
      : [];
  const selectedMcpCustomHeaders =
    selectedNode?.type === "mcp_node" &&
    Array.isArray(selectedNode.data.custom_mcp_headers)
      ? (selectedNode.data.custom_mcp_headers as McpHeaderInput[]).filter(
          (header) => typeof header.key === "string" && header.key.trim()
        )
      : [];
  const handleNodeChange = (field: string, value: unknown, nodeId = selectedNodeId) => {
    if (isReadOnly || !nodeId) return;
    if (
      field === "label" &&
      nodes.find(node => node.id === nodeId)?.type === "interrupt" &&
      hasInterruptLabelConflict(nodes, value, nodeId)
    ) {
      addToast("Interrupt labels must be unique.", "error");
      return;
    }

    queueCanvasChange();
    setNodes((nds) => {
      const activeNode = nds.find((node) => node.id === nodeId);
      const oldInterruptMemoryKey =
        field === "label" && activeNode?.type === "interrupt"
          ? getInterruptMemoryKey(activeNode.data?.label, activeNode.id)
          : "";
      const nextInterruptMemoryKey =
        field === "label" && activeNode?.type === "interrupt"
          ? getInterruptMemoryKey(value, activeNode.id)
          : "";
      const renamedNodes =
        oldInterruptMemoryKey && nextInterruptMemoryKey
          ? renameMemoryKeyMappingsFromNodes(
              nds,
              oldInterruptMemoryKey,
              nextInterruptMemoryKey
            )
          : nds;

      const updatedNodes = renamedNodes.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              data: {
                ...n.data,
                [field]: value,
                ...(field === "label" && n.type === "interrupt"
                  ? {
                      output_mapping: {
                        ...((n.data.output_mapping || {}) as Record<
                          string,
                          string
                        >),
                        human_input: nextInterruptMemoryKey,
                      },
                    }
                  : {}),
              },
            }
          : n
      );
      const utilityOutputLabel =
        field === "label" && activeNode && typeof value === "string"
          ? getUtilityNodeOutputLabel(activeNode.type, value)
          : undefined;
      const withRenamedInputs = utilityOutputLabel
        ? renameConnectedDynamicInputs(
            updatedNodes,
            activeDataConnections({ nodes: nds, edges, editor: editorMetadata }),
            nodeId,
            utilityOutputLabel,
          )
        : updatedNodes;
      return field === "label" && activeNode?.type === "file_export"
        ? renameResponseFileExports({ nodes: withRenamedInputs, edges, editor: editorMetadata }).nodes
        : withRenamedInputs;
    });
  };

  const updateUtilityValueData = (
    data: ConstantValueNodeData | BuildArrayNodeData,
    options: { disconnectInputs?: string[]; disconnectOutput?: boolean } = {}
  ) => {
    if (isReadOnly || !selectedNodeId) return;
    let next: GraphSnapshot = {
      nodes: nodes.map(node => node.id === selectedNodeId ? { ...node, data } as ManifestNode : node),
      edges,
      editor: editorMetadata,
    };
    const inputHandles = new Set((options.disconnectInputs ?? []).map(id => dataPinId("input_mapping", id)));
    const wires = activeDataConnections(next).filter(wire =>
      (wire.target === selectedNodeId && inputHandles.has(wire.targetHandle)) ||
      (options.disconnectOutput && wire.source === selectedNodeId)
    );
    for (const wire of wires) next = disconnectDataWire(next, wire.id);
    next = repopulateConnectedObjectSplits(
      next,
      [selectedNodeId],
      (source, sourceKey) =>
        resolveSplitSourceProperties(
          source,
          sourceKey,
          mcpToolsCache,
        ),
    );
    queueCanvasChange();
    setNodes(next.nodes);
    setEditorMetadata(next.editor);
  };

  const updateBranchData = (
    data: BranchNodeData,
    options: { removeRouteIds?: string[] } = {}
  ) => {
    if (isReadOnly || !selectedNodeId) return;
    const next: GraphSnapshot = {
      nodes: nodes.map(node => node.id === selectedNodeId
        ? { ...node, data } as ManifestNode
        : node),
      edges: edges.filter(edge =>
        edge.source !== selectedNodeId ||
        !(options.removeRouteIds ?? []).includes(
          parseBranchRouteHandle(edge.sourceHandle) ?? ""
        )
      ),
      editor: editorMetadata,
    };
    queueCanvasChange();
    setNodes(next.nodes);
    setEdges(next.edges);
    setEditorMetadata(next.editor);
  };

  const handleBeforeDelete = useCallback<
    OnBeforeDelete<ManifestNode, OrchestrationConfig["edges"][number]>
  >(async ({ nodes: deletedNodes, edges: deletedEdges }) => {
    if (isReadOnly) return false;
    if (deletedNodes.some(node => node.type === "trigger")) {
      addToast("Trigger nodes are required and cannot be deleted.", "error");
      return false;
    }
    const nodeIds = new Set(deletedNodes.map(node => node.id));
    const edgeIds = new Set(deletedEdges.map(edge => edge.id));
    let next: GraphSnapshot = { nodes, edges, editor: editorMetadata };
    for (const wire of editorMetadata?.dataConnections ?? []) {
      if (nodeIds.has(wire.source) || nodeIds.has(wire.target) || edgeIds.has(wire.id)) next = disconnectDataWire(next, wire.id);
    }
    next = repopulateConnectedObjectSplits(
      next,
      next.nodes.filter(node => node.type === "pack_object").map(node => node.id),
      (source, sourceKey) => resolveSplitSourceProperties(source, sourceKey, mcpToolsCache),
    );
    const memoryKeys = deletedNodes.filter(node => node.type === "interrupt").map(node => getInterruptMemoryKey(node.data.label, node.id));
    queueCanvasChange();
    setNodes(cleanMemoryKeyMappingsFromNodes(next.nodes, memoryKeys).filter(node => !nodeIds.has(node.id)));
    setEdges(edges.filter(edge => !edgeIds.has(edge.id) && !nodeIds.has(edge.source) && !nodeIds.has(edge.target)));
    setEditorMetadata(next.editor);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    props.onSelectionChange?.(false);
    return false;
  }, [isReadOnly, addToast, nodes, edges, editorMetadata, queueCanvasChange, setNodes, setEdges, props, mcpToolsCache]);

  const handleNodesChange = useCallback(
    (changes: NodeChange<ManifestNode>[]) => {
      if (isReadOnly) return;
      let nextChanges = changes;
      const triggerRemoveChanges = nextChanges.filter(
        (change) =>
          change.type === "remove" &&
          nodes.find((node) => node.id === change.id)?.type === "trigger"
      );

      if (triggerRemoveChanges.length > 0) {
        addToast("Trigger nodes are required and cannot be deleted.", "error");
        nextChanges = nextChanges.filter(
          (change) =>
            change.type !== "remove" ||
            nodes.find((node) => node.id === change.id)?.type !== "trigger"
        );
      }

      if (nextChanges.length === 0) return;

      const interruptRemoveNodes = nextChanges.flatMap((change) => {
        if (change.type !== "remove") return [];

        const node = nodes.find((item) => item.id === change.id);
        return node?.type === "interrupt" ? [node] : [];
      });
      const removedInterruptMemoryKeys = interruptRemoveNodes.map((node) =>
        getInterruptMemoryKey(node.data?.label, node.id)
      );

      if (nextChanges.some(isPersistedNodeChange)) {
        queueCanvasChange();
      }
      onNodesChange(nextChanges);
      if (removedInterruptMemoryKeys.length > 0) {
        setNodes((nds) =>
          cleanMemoryKeyMappingsFromNodes(nds, removedInterruptMemoryKeys)
        );
      }
      nextChanges.forEach((change) => {
        if (change.type === "remove" && change.id === selectedNodeId) {
          setSelectedNodeId(null);
          props.onSelectionChange?.(false);
        }
      });
    },
    [
      addToast,
      onNodesChange,
      selectedNodeId,
      isReadOnly,
      queueCanvasChange,
      nodes,
      props,
      setNodes,
    ]
  );

  const onNodeDragStop = useCallback<OnNodeDrag<ManifestNode>>(
    (_event, node, currentNodes) => {
      if (isReadOnly) return;
      const movedNodeIds = new Set(
        (currentNodes.length > 0 ? currentNodes : [node]).map((item) => item.id)
      );

      setNodes((nds) => {
        const result = resolveMovedNodeCollisions(nds, movedNodeIds);
        if (!result.changed) return nds;

        queueCanvasChange();
        return result.nodes;
      });
    },
    [isReadOnly, queueCanvasChange, setNodes]
  );

  const handleEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      if (isReadOnly) return;
      const workflowChanges = changes.filter(change => !isDataWire("id" in change ? change.id : change.item.id));
      if (workflowChanges.some(isPersistedEdgeChange)) {
        queueCanvasChange();
      }
      onEdgesChange(workflowChanges);
      changes.forEach((change) => {
        if (change.type === "select" && isDataWire(change.id) && change.selected) {
          setSelectedNodeId(null);
          setSelectedEdgeId(change.id);
          props.onSelectionChange?.(true);
        }
        if (change.type === "remove" && isDataWire(change.id)) removeDataWire(change.id);
        if (change.type === "remove" && change.id === selectedEdgeId) {
          setSelectedEdgeId(null);
          props.onSelectionChange?.(false);
        }
      });
    },
    [isReadOnly, onEdgesChange, queueCanvasChange, selectedEdgeId, props, removeDataWire]
  );

  const getSplitSourceProperties = (node: ManifestNode | undefined, key: string) =>
    resolveSplitSourceProperties(node, key, mcpToolsCache);

  const activeTool =
    selectedNode?.type === "tool"
      ? getNodeToolDefinition(selectedNode)
      : null;

  const activeServerId =
    selectedNode?.type === "mcp_node" &&
    typeof selectedNode.data.serverId === "string"
      ? selectedNode.data.serverId
      : null;
  const activeServer = activeServerId
    ? serversList.find((s) => s.id === activeServerId)
    : null;
  const availableMcpTools = activeServerId
    ? mcpToolsCache[activeServerId] || []
    : [];
  const selectedMcpToolName =
    selectedNode?.type === "mcp_node"
      ? (selectedNode.data.toolName as string)
      : null;
  const selectedMcpToolDef = availableMcpTools.find(
    (t) => t.name === selectedMcpToolName
  );
  const selectedInterruptMemoryKey =
    selectedNode?.type === "interrupt"
      ? getInterruptMemoryKey(selectedNode.data.label, selectedNode.id)
      : "";
  const handleEditReferencedEntity = useCallback(
    async (section: "mcp-servers", resourceId: string | undefined) => {
      if (!resourceId) return;
      const destination = buildProjectHref(currentProject?.id, section, resourceId);
      await confirmWorkspaceChange(() => router.push(destination));
    },
    [currentProject?.id, router]
  );

  const closeActionMenu = useCallback((outsidePointerEvent?: PointerEvent) => {
    if (outsidePointerEvent?.button === 2) {
      suppressNextContextMenuRef.current = true;
    }
    setActionMenu(null);
    canvasRootRef.current?.focus();
  }, []);
  const closeNodeMenu = useCallback((restoreFocus = true) => {
    setNodeMenu(null);
    if (restoreFocus) canvasRootRef.current?.focus();
  }, []);
  const closePinMenu = useCallback((restoreFocus = true) => {
    setPinMenu(null);
    if (restoreFocus) canvasRootRef.current?.focus();
  }, []);
  const selectedIds = new Set(nodes.filter(node => (node as Node).selected).map(node => node.id));
  if (!selectedIds.size && selectedNodeId) selectedIds.add(selectedNodeId);
  const snapshot = () => graphSnapshot({ nodes, edges, editor: editorMetadata });
  const restoreHistory = (direction: "undo" | "redo") => {
    if (isReadOnly) return;
    const restored = historyRef.current[direction]();
    if (!restored) return;
    restoringHistoryRef.current = true;
    queueCanvasChange();
    setNodes(restored.nodes);
    setEdges(restored.edges);
    setEditorMetadata(restored.editor);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    props.onSelectionChange?.(false);
  };
  const copySelection = (ids = selectedIds) => {
    clipboardRef.current = copyGraphSelection(snapshot(), ids);
    pasteCountRef.current = 0;
    refreshHistory(version => version + 1);
  };
  const pasteSelection = (duplicate = false, ids = selectedIds) => {
    if (isReadOnly) return;
    const copied = duplicate ? copyGraphSelection(snapshot(), ids) : clipboardRef.current;
    if (!copied?.nodes.length) return;
    const pasted = pasteGraphSelection(copied, nodes, 60 * (duplicate ? 1 : ++pasteCountRef.current));
    queueCanvasChange();
    setNodes(previous => [...previous.map(node => ({ ...node, selected: false })), ...pasted.nodes.map(node => ({ ...node, selected: true }))]);
    setEdges(previous => [...previous, ...pasted.edges]);
    if (pasted.editor?.dataConnections?.length) setEditorMetadata(previous => ({ ...previous, dataConnections: [...(previous?.dataConnections ?? []), ...pasted.editor!.dataConnections!] }));
    setSelectedNodeId(null);
  };
  const fitGraph = () => void fitView({ nodes, padding: 0.25, duration: 200 });
  const openNodeMenu = (nodeId: string, point: { x: number; y: number }) => {
    const bounds = canvasRootRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const ids = selectedIds.has(nodeId) ? selectedIds : new Set([nodeId]);
    setActionMenu(null);
    setPinMenu(null);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    props.onSelectionChange?.(false);
    setNodes(previous => previous.map(node => ({ ...node, selected: ids.has(node.id) })));
    setEdges(previous => previous.map(edge => ({ ...edge, selected: false })));
    setNodeMenu({ x: point.x - bounds.left, y: point.y - bounds.top, nodeId, nodeIds: ids });
  };
  const openPinMenu = (nodeId: string, direction: "input" | "output", handleId: string | null, point: { x: number; y: number }) => {
    const bounds = canvasRootRef.current?.getBoundingClientRect();
    if (!bounds) return;
    setActionMenu(null);
    setNodeMenu(null);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    props.onSelectionChange?.(false);
    setPinMenu({ x: point.x - bounds.left, y: point.y - bounds.top, nodeId, direction, handleId });
  };
  const openActionMenu = (point?: { x: number; y: number }) => {
    const bounds = canvasRootRef.current?.getBoundingClientRect();
    if (!bounds) return;
    setNodeMenu(null);
    const client = point ?? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 3 };
    setPinMenu(null);
    setActionMenu({ ...getActionMenuAnchor(client, bounds), position: screenToFlowPosition(client) });
  };
  const createFromMenu = (draft: PendingCanvasNodeDraft, label: string) => {
    if (isReadOnly) return;
    const positionedDraft = actionMenu?.connection
      ? { ...draft, position: { ...draft.position, y: draft.position.y - BLUEPRINT_EXECUTION_PIN_Y_OFFSET } }
      : draft;
    const node = createCanvasNode(
      positionedDraft,
      label,
      actionMenu?.createdNodeAnchor === "top-right"
        ? draft.position.x
        : undefined,
    );
    const preview = actionMenu?.connectionPreview;
    const sourcePin = preview ? getPins(preview.fromNodeId).find(pin => dataPinId(pin.field, pin.key) === preview.fromHandleId) : undefined;
    let createdDataConnection = false;
    if (node.type === "split_object" && preview && sourcePin?.direction === "output" && sourcePin.descriptor.label === "object") {
      const sourceNode = nodes.find(source => source.id === preview.fromNodeId);
      const splitNode: ManifestNode = { ...node, data: { ...node.data, properties: getSplitSourceProperties(sourceNode, sourcePin.key) ?? {} } };
      const connected = connectDataWire({ nodes: [...nodes, splitNode], edges, editor: editorMetadata }, {
        id: `data-link:${crypto.randomUUID()}`, source: preview.fromNodeId, sourceHandle: preview.fromHandleId!,
        target: node.id, targetHandle: dataPinId("input_mapping", "object"),
      }, false);
      setNodes(previous => previous.map(item => {
        const updated = connected.nodes.find(candidate => candidate.id === item.id);
        return updated ? { ...item, data: updated.data } as ManifestNode : item;
      }));
      setEditorMetadata(connected.editor);
      createdDataConnection = true;
    }
    if (node.type === "branch" && preview && sourcePin?.direction === "output") {
      const inputId = crypto.randomUUID();
      const inputName = dynamicInputName(sourcePin, []);
      const branchNode: ManifestNode = {
        ...node,
        data: {
          ...node.data,
          inputs: [{
            id: inputId,
            name: inputName,
            type: descriptorDynamicInputType(sourcePin.descriptor),
          }],
          input_mapping: {},
          routes: (node.data.routes ?? []).map((route, index) =>
            index === 0
              ? { ...route, criterion: [{ type: "input" as const, inputId }] }
              : route
          ),
        },
      };
      const connected = connectDataWire(
        { nodes: [...nodes, branchNode], edges, editor: editorMetadata },
        {
          id: `data-link:${crypto.randomUUID()}`,
          source: preview.fromNodeId,
          sourceHandle: preview.fromHandleId!,
          target: node.id,
          targetHandle: dataPinId("input_mapping", inputId),
        },
        false
      );
      setNodes(previous => previous.map(item => {
        const updated = connected.nodes.find(candidate => candidate.id === item.id);
        return updated ? { ...item, data: updated.data } as ManifestNode : item;
      }));
      setEditorMetadata(connected.editor);
      createdDataConnection = true;
    }
    if (node.type === "response" && preview && sourcePin?.direction === "output" && sourcePin.descriptor.label === "file_export") {
      const connected = connectDataWire({ nodes: [...nodes, node], edges, editor: editorMetadata }, {
        id: `data-link:${crypto.randomUUID()}`, source: preview.fromNodeId, sourceHandle: preview.fromHandleId!,
        target: node.id, targetHandle: dataPinId("input_mapping", RESPONSE_ADD_FILE_EXPORT_ID),
      }, false);
      setNodes(previous => previous.map(item => connected.nodes.find(candidate => candidate.id === item.id) ?? item));
      setEditorMetadata(connected.editor);
      createdDataConnection = true;
    }
    if ((node.type === "pack_object" || node.type === "response" || node.type === "file_export") && preview && sourcePin?.direction === "output" && !createdDataConnection) {
      const inputId = crypto.randomUUID();
      const namedInputNode: ManifestNode = {
        ...node,
        data: {
          ...node.data,
          inputs: [{
            id: inputId,
            name: dynamicInputName(sourcePin, []),
            type: descriptorDynamicInputType(sourcePin.descriptor),
          }],
        },
      };
      const connected = connectDataWire(
        { nodes: [...nodes, namedInputNode], edges, editor: editorMetadata },
        {
          id: `data-link:${crypto.randomUUID()}`,
          source: preview.fromNodeId,
          sourceHandle: preview.fromHandleId!,
          target: node.id,
          targetHandle: dataPinId("input_mapping", inputId),
        },
        false
      );
      setNodes(previous => previous.map(item => {
        const updated = connected.nodes.find(candidate => candidate.id === item.id);
        return updated ? { ...item, data: updated.data } as ManifestNode : item;
      }));
      setEditorMetadata(connected.editor);
      createdDataConnection = true;
    }
    if (node.type === "build_array" && preview && sourcePin?.direction === "output") {
      const itemType = descriptorUtilityValueType(sourcePin.descriptor);
      if (itemType && !sourcePin.descriptor.isArray) {
        const inputId = crypto.randomUUID();
        const arrayNode: ManifestNode = {
          ...node,
          data: {
            ...node.data,
            item_type: itemType,
            items: [{ id: inputId, name: connectedVariableName(sourcePin) }],
            output_mapping: { value: utilityValueOutputKey(node.id) },
          },
        };
        const connected = connectDataWire(
          { nodes: [...nodes, arrayNode], edges, editor: editorMetadata },
          {
            id: `data-link:${crypto.randomUUID()}`,
            source: preview.fromNodeId,
            sourceHandle: preview.fromHandleId!,
            target: node.id,
            targetHandle: dataPinId("input_mapping", inputId),
          },
          false
        );
        setNodes(previous => previous.map(item => {
          const updated = connected.nodes.find(candidate => candidate.id === item.id);
          return updated ? { ...item, data: updated.data } as ManifestNode : item;
        }));
        setEditorMetadata(connected.editor);
        createdDataConnection = true;
      }
    }
    if (node.type === "constant_value" && preview && sourcePin?.direction === "input") {
      const buildArrayTarget = nodes.find(candidate =>
        candidate.id === preview.fromNodeId &&
        candidate.type === "build_array" &&
        sourcePin.key === BUILD_ARRAY_ADD_INPUT_ID
      );
      const namedInputTarget = nodes.find(candidate =>
        candidate.id === preview.fromNodeId &&
        ((candidate.type === "pack_object" && sourcePin.key === PACK_OBJECT_ADD_INPUT_ID) ||
          (candidate.type === "response" && sourcePin.key === RESPONSE_ADD_INPUT_ID) ||
          (candidate.type === "interrupt" && sourcePin.key === INTERRUPT_ADD_INPUT_ID) ||
          (candidate.type === "file_export" && sourcePin.key === FILE_EXPORT_ADD_CONTENT_ID))
      );
      const branchTarget = nodes.find(candidate =>
        candidate.id === preview.fromNodeId &&
        candidate.type === "branch" &&
        sourcePin.key === BRANCH_ADD_INPUT_ID
      );
      const toolTarget = nodes.find(candidate =>
        candidate.id === preview.fromNodeId &&
        candidate.type === "tool" &&
        sourcePin.key === TOOL_ADD_INPUT_ID
      );
      const valueType = descriptorUtilityValueType(sourcePin.descriptor) ??
        (buildArrayTarget || namedInputTarget || branchTarget || toolTarget || sourcePin.descriptor.label === "any" ? "string" : undefined);
      const canConnect = valueType && !sourcePin.descriptor.isArray;
      if (canConnect) {
        const valueNode: ManifestNode = { ...node, data: { ...node.data, value_type: valueType, value: defaultUtilityValue(valueType) } };
        const outputLabel = getUtilityNodeOutputLabel(
          valueNode.type,
          valueNode.data.label,
        ) ?? "value";
        const addedToolInput = toolTarget &&
          addConnectedToolInput(toolTarget, { key: "value", label: outputLabel, descriptor: { label: valueType } });
        const inputId = addedToolInput?.key ??
          (buildArrayTarget || namedInputTarget || branchTarget ? crypto.randomUUID() : undefined);
        const connectionNodes = [...nodes, valueNode].map(candidate => {
          if (!inputId) return candidate;
          if (candidate.id === addedToolInput?.node.id) return addedToolInput.node;
          if (candidate.id === buildArrayTarget?.id && candidate.type === "build_array") {
            return {
              ...candidate,
              data: {
                ...candidate.data,
                item_type: valueType,
                items: [
                  ...(candidate.data.items ?? []),
                  { id: inputId, name: outputLabel },
                ],
                output_mapping: {
                  ...candidate.data.output_mapping,
                  value: candidate.data.output_mapping?.value ?? utilityValueOutputKey(candidate.id),
                },
              },
            };
          }
          if (candidate.id === namedInputTarget?.id && (candidate.type === "pack_object" || candidate.type === "response" || candidate.type === "interrupt" || candidate.type === "file_export")) {
            return {
              ...candidate,
              data: {
                ...candidate.data,
                inputs: [
                  ...(candidate.data.inputs ?? []),
                  {
                    id: inputId,
                    name: dynamicInputName(
                      { key: "value", label: outputLabel },
                      candidate.data.inputs ?? [],
                      undefined,
                      candidate.type === "response" ? (candidate.data.file_exports ?? []).map(input => input.name) : [],
                    ),
                    type: valueType,
                  },
                ],
              },
            };
          }
          if (candidate.id === branchTarget?.id && candidate.type === "branch") {
            return {
              ...candidate,
              data: {
                ...candidate.data,
                inputs: [
                  ...(candidate.data.inputs ?? []),
                  {
                    id: inputId!,
                    name: dynamicInputName(
                      { key: "value", label: outputLabel },
                      candidate.data.inputs ?? [],
                    ),
                    type: valueType,
                  },
                ],
              },
            };
          }
          return candidate;
        }) as ManifestNode[];
        let connected = connectDataWire({ nodes: connectionNodes, edges, editor: editorMetadata }, {
          id: `data-link:${crypto.randomUUID()}`, source: node.id, sourceHandle: dataPinId("output_mapping", "value"),
          target: preview.fromNodeId,
          targetHandle: inputId
            ? dataPinId("input_mapping", inputId)
            : preview.fromHandleId!,
        }, false);
        if (namedInputTarget?.type === "pack_object") {
          connected = repopulateConnectedObjectSplits(
            connected,
            [namedInputTarget.id],
            (source, sourceKey) => resolveSplitSourceProperties(
              source,
              sourceKey,
              mcpToolsCache,
            ),
          );
        }
        setNodes(previous => previous.map(item => {
          const updated = connected.nodes.find(candidate => candidate.id === item.id);
          return updated ? { ...item, data: updated.data } as ManifestNode : item;
        }));
        setEditorMetadata(connected.editor);
        createdDataConnection = true;
      }
    }
    if (node.type === "pack_object" && preview && sourcePin?.direction === "input" && sourcePin.descriptor.label === "object") {
      const connected = connectDataWire({ nodes: [...nodes, node], edges, editor: editorMetadata }, {
        id: `data-link:${crypto.randomUUID()}`, source: node.id, sourceHandle: dataPinId("output_mapping", "object"),
        target: preview.fromNodeId, targetHandle: preview.fromHandleId!,
      }, false);
      setNodes(previous => previous.map(item => {
        const updated = connected.nodes.find(candidate => candidate.id === item.id);
        return updated ? { ...item, data: updated.data } as ManifestNode : item;
      }));
      setEditorMetadata(connected.editor);
      createdDataConnection = true;
    }
    if (preview && sourcePin && !createdDataConnection) {
      const candidatePin = getNodeDataPinDefinitions(node, {
        mcpTools: mcpToolsCache,
      }).find(pin => {
        const descriptor = pin.descriptor ?? UNKNOWN_DATA_PIN_TYPE;
        const compatible = sourcePin.direction === "output"
          ? pin.direction === "input" &&
              compatibleDataTypes(sourcePin.descriptor, descriptor)
          : pin.direction === "output" &&
              compatibleDataTypes(descriptor, sourcePin.descriptor);
        const targetsBuildArrayInput =
          sourcePin.direction === "input" &&
          nodes.some(candidate =>
            candidate.id === preview.fromNodeId &&
            candidate.type === "build_array" &&
            sourcePin.key === BUILD_ARRAY_ADD_INPUT_ID
          );
        return compatible &&
          (!targetsBuildArrayInput ||
            (!descriptor.isArray && Boolean(descriptorUtilityValueType(descriptor))));
      });
      if (candidatePin) {
        const candidateDescriptor = candidatePin.descriptor ?? UNKNOWN_DATA_PIN_TYPE;
        let connectionNodes = [...nodes, node];
        let targetHandle = preview.fromHandleId!;
        if (sourcePin.direction === "input") {
          const dynamicTarget = connectionNodes.find(candidate =>
            candidate.id === preview.fromNodeId &&
            ((candidate.type === "branch" && sourcePin.key === BRANCH_ADD_INPUT_ID) ||
              (candidate.type === "pack_object" && sourcePin.key === PACK_OBJECT_ADD_INPUT_ID) ||
              (candidate.type === "response" && sourcePin.key === RESPONSE_ADD_INPUT_ID) ||
              (candidate.type === "interrupt" && sourcePin.key === INTERRUPT_ADD_INPUT_ID) ||
              (candidate.type === "file_export" && sourcePin.key === FILE_EXPORT_ADD_CONTENT_ID) ||
              (candidate.type === "build_array" && sourcePin.key === BUILD_ARRAY_ADD_INPUT_ID))
          );
          const toolTarget = connectionNodes.find(candidate =>
            candidate.id === preview.fromNodeId &&
            candidate.type === "tool" &&
            sourcePin.key === TOOL_ADD_INPUT_ID
          );
          const addedToolInput = toolTarget &&
            addConnectedToolInput(toolTarget, { ...candidatePin, descriptor: candidateDescriptor });
          if (addedToolInput) {
            connectionNodes = connectionNodes.map(candidate =>
              candidate.id === addedToolInput.node.id ? addedToolInput.node : candidate);
            targetHandle = dataPinId("input_mapping", addedToolInput.key);
          } else if (
            dynamicTarget?.type === "branch" ||
            dynamicTarget?.type === "pack_object" ||
            dynamicTarget?.type === "response" ||
            dynamicTarget?.type === "interrupt" ||
            dynamicTarget?.type === "file_export" ||
            dynamicTarget?.type === "build_array"
          ) {
            const inputId = crypto.randomUUID();
            if (dynamicTarget.type === "build_array") {
              const itemType = descriptorUtilityValueType(candidateDescriptor)!;
              connectionNodes = connectionNodes.map(candidate =>
                candidate.id === dynamicTarget.id && candidate.type === "build_array"
                  ? {
                      ...candidate,
                      data: {
                        ...candidate.data,
                        item_type: itemType,
                        items: [
                          ...(candidate.data.items ?? []),
                          { id: inputId, name: candidatePin.key },
                        ],
                        output_mapping: {
                          ...candidate.data.output_mapping,
                          value: candidate.data.output_mapping?.value ??
                            utilityValueOutputKey(candidate.id),
                        },
                      },
                    }
                  : candidate
              ) as ManifestNode[];
            } else {
              connectionNodes = connectionNodes.map(candidate =>
                candidate.id === dynamicTarget.id &&
                (candidate.type === "branch" || candidate.type === "pack_object" || candidate.type === "response" || candidate.type === "interrupt" || candidate.type === "file_export")
                  ? {
                      ...candidate,
                      data: {
                        ...candidate.data,
                        inputs: [
                          ...(candidate.data.inputs ?? []),
                          {
                            id: inputId,
                            name: dynamicInputName(
                              { key: candidatePin.key },
                              candidate.data.inputs ?? [],
                              undefined,
                              candidate.type === "response" ? (candidate.data.file_exports ?? []).map(input => input.name) : [],
                            ),
                            type: descriptorDynamicInputType(candidateDescriptor),
                          },
                        ],
                      },
                    }
                  : candidate
              ) as ManifestNode[];
            }
            targetHandle = dataPinId("input_mapping", inputId);
          }
        }
        const connection = sourcePin.direction === "output"
          ? {
              id: `data-link:${crypto.randomUUID()}`,
              source: preview.fromNodeId,
              sourceHandle: preview.fromHandleId!,
              target: node.id,
              targetHandle: dataPinId(candidatePin.field, candidatePin.key),
            }
          : {
              id: `data-link:${crypto.randomUUID()}`,
              source: node.id,
              sourceHandle: dataPinId(candidatePin.field, candidatePin.key),
              target: preview.fromNodeId,
              targetHandle,
            };
        let connected = connectDataWire(
          { nodes: connectionNodes, edges, editor: editorMetadata },
          connection,
          false,
        );
        connected = repopulateConnectedObjectSplits(
          connected,
          [connection.source],
          (source, sourceKey) => resolveSplitSourceProperties(
            source,
            sourceKey,
            mcpToolsCache,
          ),
        );
        setNodes(previous => previous.map(item => {
          const updated = connected.nodes.find(candidate => candidate.id === item.id);
          return updated ? { ...item, data: updated.data } as ManifestNode : item;
        }));
        setEditorMetadata(connected.editor);
      }
    }
    if (actionMenu?.connection) {
      const connection = actionMenu.connection;
      const createdRouteHandle = node.type === "branch"
        ? branchRouteHandle(node.data.routes?.[0]?.id ?? "")
        : null;
      const nextEdge: ManifestEdge = {
        id: `edge_${crypto.randomUUID()}`,
        source: connection.type === "source" ? connection.nodeId : node.id,
        target: connection.type === "source" ? node.id : connection.nodeId,
        sourceHandle: connection.type === "source"
          ? connection.handleId ?? null
          : createdRouteHandle,
        targetHandle: connection.type === "target"
          ? connection.handleId ?? null
          : null,
        type: "shiftEdge",
        data: { shift: 0 },
      };
      setEdges(previous => {
        const conflictingIds = new Set(
          getConflictingExecutionEdgeIds(previous, nextEdge)
        );
        return addEdge(
          nextEdge,
          previous.filter(edge => !conflictingIds.has(edge.id))
        );
      });
    }
    closeActionMenu();
    if (node.type === "tool") {
      setSelectedNodeId(node.id);
      props.onSelectionChange?.(true);
    }
  };
  const menuPosition = actionMenu?.position ?? { x: 0, y: 0 };
  const creationActions: CanvasAction[] = [];
  const connectionNode = nodes.find(node => node.id === actionMenu?.connection?.nodeId);
  const canCreateType = (type: CanvasNodeType) => !isReadOnly &&
    !(type === "trigger" && nodes.some(node => node.type === "trigger")) &&
    !(actionMenu?.connection?.type === "source" && (type === "trigger" || connectionNode?.type === "response")) &&
    !(actionMenu?.connection?.type === "target" && (type === "response" || connectionNode?.type === "trigger"));
  const pendingDataNode = nodes.find(node =>
    node.id === actionMenu?.connectionPreview?.fromNodeId
  );
  const pendingDataHandle = parseDataPin(
    actionMenu?.connectionPreview?.fromHandleId,
  );
  const pendingDataPin = (() => {
    if (!pendingDataNode || !pendingDataHandle) return undefined;
    const resolved = getNodeDataPinDefinitions(
      pendingDataNode,
      { mcpTools: mcpToolsCache },
    ).find(pin =>
      pin.field === pendingDataHandle.field && pin.key === pendingDataHandle.key
    );
    if (resolved) return resolved;
    if (pendingDataHandle.field !== "input_mapping") return undefined;
    if (pendingDataNode.type === "response" && pendingDataHandle.key === RESPONSE_ADD_FILE_EXPORT_ID) {
      return { ...pendingDataHandle, direction: "input" as const,
        descriptor: { ...getToolInputTypeDescriptor("file_export"), optional: true } };
    }

    if (
      (pendingDataNode.type === "branch" &&
        pendingDataHandle.key === BRANCH_ADD_INPUT_ID) ||
      (pendingDataNode.type === "pack_object" &&
        pendingDataHandle.key === PACK_OBJECT_ADD_INPUT_ID) ||
      (pendingDataNode.type === "response" &&
        pendingDataHandle.key === RESPONSE_ADD_INPUT_ID) ||
      (pendingDataNode.type === "interrupt" &&
        pendingDataHandle.key === INTERRUPT_ADD_INPUT_ID) ||
      (pendingDataNode.type === "file_export" &&
        pendingDataHandle.key === FILE_EXPORT_ADD_CONTENT_ID) ||
      (pendingDataNode.type === "tool" &&
        pendingDataHandle.key === TOOL_ADD_INPUT_ID)
    ) {
      return {
        ...pendingDataHandle,
        direction: "input" as const,
        descriptor: { ...UNKNOWN_DATA_PIN_TYPE, label: "any", optional: true },
      };
    }
    if (
      pendingDataNode.type === "build_array" &&
      pendingDataHandle.key === BUILD_ARRAY_ADD_INPUT_ID
    ) {
      const descriptor = pendingDataNode.data.items?.length
        ? getToolInputTypeDescriptor(pendingDataNode.data.item_type ?? "unknown")
        : { ...UNKNOWN_DATA_PIN_TYPE, label: "any" };
      return {
        ...pendingDataHandle,
        direction: "input" as const,
        descriptor: { ...descriptor, optional: true },
      };
    }
    return undefined;
  })();
  const resolvedPendingDataPin = pendingDataPin
    ? {
        ...pendingDataPin,
        descriptor: pendingDataPin.descriptor ?? UNKNOWN_DATA_PIN_TYPE,
      }
    : undefined;
  const canCreateDraft = (
    draft: PendingCanvasNodeDraft,
    label: string,
  ) => {
    if (!canCreateType(draft.type)) return false;
    if (!resolvedPendingDataPin) return true;
    if (resolvedPendingDataPin.descriptor.label === "file_export") {
      return draft.type === (resolvedPendingDataPin.direction === "input" ? "file_export" : "response");
    }
    if (
      resolvedPendingDataPin.direction === "input" &&
      !["constant_value", "build_array", "split_object", "pack_object", "file_export"].includes(
        draft.type,
      )
    ) {
      return false;
    }

    if (resolvedPendingDataPin.direction === "output") {
      if (draft.type === "branch" || draft.type === "pack_object" || draft.type === "response" || draft.type === "file_export") return true;
      if (draft.type === "build_array") {
        return !resolvedPendingDataPin.descriptor.isArray &&
          Boolean(descriptorUtilityValueType(resolvedPendingDataPin.descriptor));
      }
    } else if (draft.type === "constant_value") {
      const createsUntypedUtilityInput =
        (pendingDataNode?.type === "branch" &&
          pendingDataHandle?.key === BRANCH_ADD_INPUT_ID) ||
        (pendingDataNode?.type === "pack_object" &&
          pendingDataHandle?.key === PACK_OBJECT_ADD_INPUT_ID) ||
        (pendingDataNode?.type === "response" &&
          pendingDataHandle?.key === RESPONSE_ADD_INPUT_ID) ||
        (pendingDataNode?.type === "interrupt" &&
          pendingDataHandle?.key === INTERRUPT_ADD_INPUT_ID) ||
        (pendingDataNode?.type === "file_export" &&
          pendingDataHandle?.key === FILE_EXPORT_ADD_CONTENT_ID) ||
        (pendingDataNode?.type === "tool" &&
          pendingDataHandle?.key === TOOL_ADD_INPUT_ID) ||
        (pendingDataNode?.type === "build_array" &&
          pendingDataHandle?.key === BUILD_ARRAY_ADD_INPUT_ID);
      if (createsUntypedUtilityInput || resolvedPendingDataPin.descriptor.label === "any") return true;
      return !resolvedPendingDataPin.descriptor.isArray &&
        Boolean(descriptorUtilityValueType(resolvedPendingDataPin.descriptor));
    }

    const candidate = buildCanvasNode(
      "__pending_context_node__",
      draft,
      label,
    );
    return getNodeDataPinDefinitions(candidate, {
      mcpTools: mcpToolsCache,
    }).some(pin => {
      const descriptor = pin.descriptor ?? UNKNOWN_DATA_PIN_TYPE;
      const compatible = resolvedPendingDataPin.direction === "output"
        ? pin.direction === "input" &&
            compatibleDataTypes(resolvedPendingDataPin.descriptor, descriptor)
        : pin.direction === "output" &&
            compatibleDataTypes(descriptor, resolvedPendingDataPin.descriptor);
      if (
        compatible &&
        resolvedPendingDataPin.direction === "input" &&
        pendingDataNode?.type === "build_array" &&
        pendingDataHandle?.key === BUILD_ARRAY_ADD_INPUT_ID
      ) {
        return !descriptor.isArray && Boolean(descriptorUtilityValueType(descriptor));
      }
      return compatible;
    });
  };
  for (const type of ["trigger", "response", "branch", "interrupt"] as const) {
    const label = type === "interrupt" ? getUniqueInterruptLabel(nodes) : type === "trigger" ? "Trigger" : type === "response" ? "Response" : "Path Selector";
    const draft = { type, position: menuPosition };
    if (canCreateDraft(draft, label)) {
      const actionLabel = type === "trigger" ? "Add trigger" : type === "response" ? "Response" : type === "branch" ? "Path Selector" : "Interrupt";
      const icon = CANVAS_NODE_THEMES[type].Icon;
      creationActions.push({ id: type, label: actionLabel, category: "Flow control", icon, run: () => createFromMenu(draft, label) });
    }
  }
  if (!isReadOnly && !actionMenu?.connection) {
    for (const type of ["constant_value", "build_array", "split_object", "pack_object", "file_export"] as const) {
      const label = type === "constant_value"
        ? "Constant"
        : type === "build_array"
          ? "Build Array"
          : type === "split_object"
            ? "Unpack Object"
            : type === "file_export" ? "Export File" : "Pack Object";
      const draft = { type, position: menuPosition };
      if (canCreateDraft(draft, label)) {
        creationActions.push({
          id: type,
          label,
          description: CANVAS_NODE_THEMES[type].description,
          category: "Utilities",
          icon: CANVAS_NODE_THEMES[type].Icon,
          run: () => createFromMenu(draft, label),
        });
      }
    }
  }
  const toolDraft: PendingCanvasNodeDraft = {
    type: "tool", position: menuPosition,
    tool: { name: "Tool", description: "", prompt_template: "",
      input_schema: resolvedPendingDataPin?.direction === "output"
        ? { [resolvedPendingDataPin.key]: resolvedPendingDataPin.descriptor.label }
        : {}, output_schema: {} },
  };
  if (canCreateDraft(toolDraft, "Tool")) creationActions.push({
    id: "create-tool", label: "Tool", category: "Tools", icon: CANVAS_NODE_THEMES.tool.Icon,
    run: () => createFromMenu(toolDraft, "Tool"),
  });
  serversList.forEach(server => {
    const draft = { type: "mcp_node" as const, position: menuPosition, server };
    if (canCreateDraft(draft, server.name)) creationActions.push({ id: server.id, label: server.name, category: "MCP servers", icon: CANVAS_NODE_THEMES.mcp_node.Icon, run: () => createFromMenu(draft, server.name) });
  });
  if (!isReadOnly && !resolvedPendingDataPin) creationActions.push({
    id: "add-server", label: "Add Server", category: "MCP servers", icon: Plus,
    run: () => { closeActionMenu(); void handleEditReferencedEntity("mcp-servers", "new"); },
  });
  const inspectNode = (id: string) => {
    setNodes(previous => previous.map(node => ({ ...node, selected: node.id === id })));
    setSelectedNodeId(id);
    setSelectedEdgeId(null);
    props.onSelectionChange?.(true);
  };
  const pinsByNode = useMemo(() => {
    const result = new Map<string, BlueprintPin[]>();
    const objectInputNames = new Map<string, string>();
    const graph = { nodes, edges, editor: editorMetadata };
    for (const wire of activeDataConnections(graph)) {
      const target = nodes.find(node => node.id === wire.target);
      const targetPin = parseDataPin(wire.targetHandle);
      if (
        target?.type !== "split_object" ||
        targetPin?.field !== "input_mapping" ||
        targetPin.key !== "object"
      ) continue;
      const sourceName = dataConnectionSourceName(graph, wire);
      if (sourceName) objectInputNames.set(target.id, sourceName);
    }
    for (const node of nodes) {
      const pins = getNodeDataPinDefinitions(node, {
        mcpTools: mcpToolsCache,
      }).map((pin): BlueprintPin => {
        const descriptor = pin.descriptor ?? UNKNOWN_DATA_PIN_TYPE;
        const buildArrayInput =
          node.type === "build_array"
            ? node.data.items?.find((item) => item.id === pin.key)
            : undefined;
        const dynamicInputLabel =
          node.type === "branch" || node.type === "pack_object" || node.type === "response" || node.type === "interrupt" || node.type === "file_export"
            ? node.data.inputs?.find(input => input.id === pin.key)?.name
            : node.type === "split_object" &&
          pin.field === "input_mapping" &&
          pin.key === "object"
            ? objectInputNames.get(node.id)
            : buildArrayInput
              ? buildArrayInput.name
              : undefined;
        const displayLabel = (node.type === "response"
          ? node.data.file_exports?.find(input => input.id === pin.key)?.name
          : undefined) ?? dynamicInputLabel ?? (
          pin.direction === "output"
            ? getUtilityNodeOutputLabel(node.type, node.data.label)
            : undefined
        );

        return {
          key: pin.key,
          ...(node.type === "response" && node.data.file_exports?.some(input => input.id === pin.key) ? { section: "file_exports" as const } : {}),
          ...(displayLabel ? { label: displayLabel } : {}),
          descriptor,
          direction: pin.direction,
          field: pin.field,
          value: pin.value,
          ...(pin.readOnly ? { readOnly: true } : {}),
        };
      });
      if (node.type === "branch") {
        pins.push({
          key: BRANCH_ADD_INPUT_ID,
          label: "Add input",
          descriptor: {
            ...UNKNOWN_DATA_PIN_TYPE,
            label: "any",
            optional: true,
          },
          direction: "input",
          field: "input_mapping",
        });
      }
      if (node.type === "pack_object" || node.type === "response" || node.type === "interrupt" || node.type === "file_export") {
        pins.push({
          key: node.type === "file_export" ? FILE_EXPORT_ADD_CONTENT_ID : node.type === "response" ? RESPONSE_ADD_INPUT_ID
            : node.type === "interrupt" ? INTERRUPT_ADD_INPUT_ID : PACK_OBJECT_ADD_INPUT_ID,
          label: node.type === "file_export" ? "Add content" : "Add input",
          descriptor: {
            ...UNKNOWN_DATA_PIN_TYPE,
            label: "any",
            optional: true,
          },
          direction: "input",
          field: "input_mapping",
        });
      }
      if (node.type === "response") {
        pins.push({ key: RESPONSE_ADD_FILE_EXPORT_ID, label: "Add file export", section: "file_exports",
          descriptor: { ...getToolInputTypeDescriptor("file_export"), optional: true },
          direction: "input", field: "input_mapping" });
      }
      if (node.type === "tool" && node.data.tool) {
        pins.push({
          key: TOOL_ADD_INPUT_ID,
          label: "Add input",
          descriptor: { ...UNKNOWN_DATA_PIN_TYPE, label: "any", optional: true },
          direction: "input",
          field: "input_mapping",
        });
      }
      if (node.type === "build_array") {
        const itemType = node.data.items?.length ? node.data.item_type : undefined;
        pins.push({
          key: BUILD_ARRAY_ADD_INPUT_ID,
          label: "Add input",
          descriptor: itemType
            ? { ...getToolInputTypeDescriptor(itemType), optional: true }
            : { ...UNKNOWN_DATA_PIN_TYPE, label: "any", optional: true },
          direction: "input",
          field: "input_mapping",
        });
      }
      result.set(node.id, pins);
    }
    return result;
  }, [
    edges,
    editorMetadata,
    mcpToolsCache,
    nodes,
  ]);
  const getPins = useCallback(
    (id: string): BlueprintPin[] => pinsByNode.get(id) ?? [],
    [pinsByNode]
  );
  const portsByNode = useMemo(
    () =>
      new Map(
        [...pinsByNode].map(([nodeId, pins]) => [
          nodeId,
          new Map(
            pins.map((pin) => [dataPinId(pin.field, pin.key), pin] as const)
          ),
        ])
      ),
    [pinsByNode]
  );
  const portFor = useCallback(
    (id: string, handle: string | null | undefined) =>
      handle ? portsByNode.get(id)?.get(handle) : undefined,
    [portsByNode]
  );
  const connectionProblem = (
    connection: { source: string; target: string; sourceHandle?: string | null; targetHandle?: string | null }
  ) => {
    const sourceIsData = isDataPin(connection.sourceHandle);
    const targetIsData = isDataPin(connection.targetHandle);
    if (sourceIsData !== targetIsData) return "Data ports cannot connect to execution ports.";
    if (!sourceIsData && [connection.source, connection.target].some(id => ["split_object", "pack_object", "constant_value", "build_array", "file_export"].includes(nodes.find(node => node.id === id)?.type ?? ""))) return "Utility nodes have data pins only.";
    if (!sourceIsData) {
      const sourceNode = nodes.find(node => node.id === connection.source);
      const targetNode = nodes.find(node => node.id === connection.target);
      if (sourceNode?.type === "response" || targetNode?.type === "trigger") return "Execution must flow from an output to an input.";
      if (sourceNode?.type === "branch") {
        const routeId = parseBranchRouteHandle(connection.sourceHandle);
        if (!routeId || !sourceNode.data.routes?.some(route => route.id === routeId)) {
          return "Connect from one of the Path Selector node's named routes.";
        }
      } else if (connection.sourceHandle) {
        return "Execution must flow from an execution output.";
      }
      return null;
    }
    if (connection.source === connection.target) return "Connect data between different nodes.";
    const source = portFor(connection.source, connection.sourceHandle);
    const target = portFor(connection.target, connection.targetHandle);
    if (!source || !target || source.direction !== "output" || target.direction !== "input") return "Connect a data output to a data input.";
    const targetNode = nodes.find(node => node.id === connection.target);
    if (
      targetNode?.type === "build_array" &&
      target.key === BUILD_ARRAY_ADD_INPUT_ID &&
      (source.descriptor.isArray || !descriptorUtilityValueType(source.descriptor))
    ) {
      return "Build Array inputs must be string, number, boolean, or object values.";
    }
    if (!compatibleDataTypes(source.descriptor, target.descriptor)) return `Cannot connect ${source.descriptor.label} to ${target.descriptor.label}.`;
    return null;
  };
  const onConnect = (connection: Connection, replacingId?: string) => {
    if (isReadOnly) return;
    const problem = connectionProblem(connection);
    if (problem) { addToast(problem, "error"); return; }
    if (!isDataPin(connection.sourceHandle)) {
      if (replacingId) {
        queueCanvasChange();
        setEdges(previous => {
          const conflictingIds = new Set(
            getConflictingExecutionEdgeIds(previous, connection, replacingId)
          );
          return previous
            .filter(edge => !conflictingIds.has(edge.id))
            .map(edge => edge.id === replacingId ? {
              ...edge,
              source: connection.source,
              target: connection.target,
              sourceHandle: connection.sourceHandle,
              targetHandle: connection.targetHandle,
            } : edge);
        });
      } else addWorkflowConnection(connection);
      return;
    }
    const sourcePin = portFor(connection.source, connection.sourceHandle)!;
    const targetPin = portFor(connection.target, connection.targetHandle)!;
    const createsBranchInput =
      targetPin.field === "input_mapping" &&
      targetPin.key === BRANCH_ADD_INPUT_ID &&
      nodes.find(node => node.id === connection.target)?.type === "branch";
    const createsPackObjectInput =
      targetPin.field === "input_mapping" &&
      targetPin.key === PACK_OBJECT_ADD_INPUT_ID &&
      nodes.find(node => node.id === connection.target)?.type === "pack_object";
    const createsBuildArrayInput =
      targetPin.field === "input_mapping" &&
      targetPin.key === BUILD_ARRAY_ADD_INPUT_ID &&
      nodes.find(node => node.id === connection.target)?.type === "build_array";
    const createsResponseInput =
      targetPin.field === "input_mapping" &&
      targetPin.key === RESPONSE_ADD_INPUT_ID &&
      nodes.find(node => node.id === connection.target)?.type === "response";
    const createsInterruptInput =
      targetPin.field === "input_mapping" &&
      targetPin.key === INTERRUPT_ADD_INPUT_ID &&
      nodes.find(node => node.id === connection.target)?.type === "interrupt";
    const createsFileExportInput =
      targetPin.field === "input_mapping" &&
      targetPin.key === FILE_EXPORT_ADD_CONTENT_ID &&
      nodes.find(node => node.id === connection.target)?.type === "file_export";
    const createsToolInput =
      targetPin.field === "input_mapping" &&
      targetPin.key === TOOL_ADD_INPUT_ID &&
      nodes.find(node => node.id === connection.target)?.type === "tool";
    const createsDynamicInput = createsBranchInput || createsPackObjectInput || createsBuildArrayInput || createsResponseInput || createsInterruptInput || createsFileExportInput || createsToolInput;
    let next: GraphSnapshot = { nodes, edges, editor: editorMetadata };
    const changedPackObjectIds = new Set<string>();
    if (replacingId) {
      const replacedWire = activeDataConnections(next).find(wire => wire.id === replacingId);
      if (nodes.find(node => node.id === replacedWire?.target)?.type === "pack_object") {
        changedPackObjectIds.add(replacedWire!.target);
      }
      const preservesBranchInput =
        !createsDynamicInput &&
        replacedWire?.target === connection.target &&
        replacedWire.targetHandle === connection.targetHandle &&
        nodes.find(node => node.id === connection.target)?.type === "branch";
      const preservesPackObjectInput =
        !createsDynamicInput &&
        replacedWire?.target === connection.target &&
        replacedWire.targetHandle === connection.targetHandle &&
        nodes.find(node => node.id === connection.target)?.type === "pack_object";
      const preservesBuildArrayInput =
        !createsDynamicInput &&
        replacedWire?.target === connection.target &&
        replacedWire.targetHandle === connection.targetHandle &&
        nodes.find(node => node.id === connection.target)?.type === "build_array";
      next = disconnectDataWire(next, replacingId, {
        preserveObjectSplitDerivations:
          replacedWire?.target === connection.target &&
          replacedWire.targetHandle === connection.targetHandle,
        preserveBranchInput: preservesBranchInput,
        preservePackObjectInput: preservesPackObjectInput,
        preserveBuildArrayInput: preservesBuildArrayInput,
        preserveFileExportInput: !createsDynamicInput &&
          replacedWire?.target === connection.target &&
          replacedWire.targetHandle === connection.targetHandle &&
          nodes.find(node => node.id === connection.target)?.type === "file_export",
        preserveResponseInput: !createsDynamicInput &&
          replacedWire?.target === connection.target &&
          replacedWire.targetHandle === connection.targetHandle &&
          nodes.find(node => node.id === connection.target)?.type === "response",
        preserveInterruptInput: !createsDynamicInput &&
          replacedWire?.target === connection.target &&
          replacedWire.targetHandle === connection.targetHandle &&
          nodes.find(node => node.id === connection.target)?.type === "interrupt",
        preserveToolInput: !createsDynamicInput &&
          replacedWire?.target === connection.target &&
          replacedWire.targetHandle === connection.targetHandle &&
          nodes.find(node => node.id === connection.target)?.type === "tool",
      });
    }
    let targetHandle = connection.targetHandle!;
    let aggregateInput = targetPin.field === "input_mapping" && targetPin.descriptor.isArray;
    if (createsToolInput) {
      const toolNode = next.nodes.find(node => node.id === connection.target);
      const added = toolNode && addConnectedToolInput(toolNode, sourcePin);
      if (!added) return;
      next = { ...next, nodes: next.nodes.map(node => node.id === added.node.id ? added.node : node) };
      targetHandle = dataPinId("input_mapping", added.key);
      aggregateInput = false;
    } else if (createsDynamicInput) {
      const dynamicNode = next.nodes.find(node =>
        node.id === connection.target &&
        (node.type === "branch" || node.type === "pack_object" || node.type === "response" || node.type === "interrupt" || node.type === "file_export" || node.type === "build_array")
      );
      if (!dynamicNode || (dynamicNode.type !== "branch" && dynamicNode.type !== "pack_object" && dynamicNode.type !== "response" && dynamicNode.type !== "interrupt" && dynamicNode.type !== "file_export" && dynamicNode.type !== "build_array")) return;
      const inputId = crypto.randomUUID();
      if (dynamicNode.type === "build_array") {
        const itemType = descriptorUtilityValueType(sourcePin.descriptor);
        if (!itemType || sourcePin.descriptor.isArray) return;
        next = {
          ...next,
          nodes: next.nodes.map(node => node.id === dynamicNode.id && node.type === "build_array"
            ? {
                ...node,
                data: {
                  ...node.data,
                  item_type: itemType,
                  items: [
                    ...(node.data.items ?? []),
                    { id: inputId, name: connectedVariableName(sourcePin) },
                  ],
                  output_mapping: {
                    ...node.data.output_mapping,
                    value: node.data.output_mapping?.value ?? utilityValueOutputKey(node.id),
                  },
                },
              }
            : node),
        };
      } else {
        const inputName = dynamicInputName(sourcePin, dynamicNode.data.inputs ?? [], undefined,
          dynamicNode.type === "response" ? (dynamicNode.data.file_exports ?? []).map(input => input.name) : []);
        next = {
          ...next,
          nodes: next.nodes.map(node => node.id === dynamicNode.id && (node.type === "branch" || node.type === "pack_object" || node.type === "response" || node.type === "interrupt" || node.type === "file_export")
            ? {
                ...node,
                data: {
                  ...node.data,
                  inputs: [
                    ...(node.data.inputs ?? []),
                    {
                      id: inputId,
                      name: inputName,
                      type: descriptorDynamicInputType(sourcePin.descriptor),
                    },
                  ],
                },
              }
            : node),
        };
      }
      targetHandle = dataPinId("input_mapping", inputId);
      aggregateInput = false;
    }
    const connectedTarget = parseDataPin(targetHandle);
    if (connectedTarget?.field === "input_mapping") {
      next = {
        ...next,
        nodes: next.nodes.map(node => {
          if (node.id !== connection.target) return node;
          if (node.type === "build_array") {
            if (!node.data.items?.some(item => item.id === connectedTarget.key)) return node;
            return {
              ...node,
              data: {
                ...node.data,
                items: node.data.items.map(item => item.id === connectedTarget.key
                  ? { ...item, name: connectedVariableName(sourcePin) }
                  : item),
              },
            };
          }
          if (node.type !== "branch" && node.type !== "pack_object" && node.type !== "response" && node.type !== "interrupt" && node.type !== "file_export") return node;
          const inputs = node.data.inputs ?? [];
          if (!inputs.some(input => input.id === connectedTarget.key)) return node;
          return {
            ...node,
            data: {
              ...node.data,
              inputs: inputs.map(input => input.id === connectedTarget.key
                ? {
                    ...input,
                    name: dynamicInputName(sourcePin, inputs, input.id,
                      node.type === "response" ? (node.data.file_exports ?? []).map(input => input.name) : []),
                    type: descriptorDynamicInputType(sourcePin.descriptor),
                  }
                : input),
            },
          };
        }),
      };
    }
    const wire: CanvasDataConnection = {
      id: replacingId ?? `data-link:${crypto.randomUUID()}`,
      source: connection.source,
      sourceHandle: connection.sourceHandle!,
      target: connection.target,
      targetHandle,
    };
    next = connectDataWire(next, wire, aggregateInput, getSplitSourceProperties);
    if (next.nodes.find(node => node.id === connection.target)?.type === "pack_object") {
      changedPackObjectIds.add(connection.target);
    }
    if (changedPackObjectIds.size > 0) {
      next = repopulateConnectedObjectSplits(
        next,
        changedPackObjectIds,
        (source, sourceKey) => resolveSplitSourceProperties(source, sourceKey, mcpToolsCache),
      );
    }
    queueCanvasChange();
    setNodes(next.nodes);
    setEditorMetadata(next.editor);
  };
  const dataWires = useMemo(
    () => activeDataConnections({ nodes, edges, editor: editorMetadata }),
    [editorMetadata, edges, nodes]
  );
  const dataConnectionAvailabilityIssues = useMemo(
    () => nodes.some(node => node.type === "trigger")
      ? getDataConnectionAvailabilityIssues(nodes, edges, dataWires)
      : [],
    [dataWires, edges, nodes]
  );
  const dataConnectionAvailabilityIssueById = useMemo(
    () => new Map(
      dataConnectionAvailabilityIssues.map(issue => [issue.connectionId, issue])
    ),
    [dataConnectionAvailabilityIssues]
  );
  const dataConnectionValidationMessages = useMemo(
    () => [...new Set(
      dataConnectionAvailabilityIssues.map(issue =>
        describeDataConnectionAvailabilityIssue(issue, nodes)
      )
    )],
    [dataConnectionAvailabilityIssues, nodes]
  );
  const connectedDataPins = useMemo(() => {
    const inputs = new Set<string>();
    const outputs = new Set<string>();
    for (const wire of dataWires) {
      outputs.add(`${wire.source}\u0000${wire.sourceHandle}`);
      inputs.add(`${wire.target}\u0000${wire.targetHandle}`);
    }
    return { inputs, outputs };
  }, [dataWires]);
  const disconnectPin = (
    nodeId: string,
    direction: "input" | "output",
    handleId: string | null
  ) => {
    if (isReadOnly) return;

    if (isDataPin(handleId)) {
      const connectedWires = dataWires.filter((wire) =>
        direction === "output"
          ? wire.source === nodeId && wire.sourceHandle === handleId
          : wire.target === nodeId && wire.targetHandle === handleId
      );
      if (connectedWires.length === 0) return;

      let next = connectedWires.reduce(
        (graph, wire) => disconnectDataWire(graph, wire.id),
        { nodes, edges, editor: editorMetadata } as GraphSnapshot
      );
      if (next.nodes.find(node => node.id === nodeId)?.type === "pack_object") {
        next = repopulateConnectedObjectSplits(
          next,
          [nodeId],
          (source, sourceKey) => resolveSplitSourceProperties(source, sourceKey, mcpToolsCache),
        );
      }
      queueCanvasChange();
      setNodes(next.nodes);
      setEditorMetadata(next.editor);
      if (connectedWires.some((wire) => wire.id === selectedEdgeId)) {
        setSelectedEdgeId(null);
        props.onSelectionChange?.(false);
      }
      return;
    }

    const connectedEdges = edges.filter((edge) =>
      direction === "output"
        ? edge.source === nodeId && (edge.sourceHandle ?? null) === handleId
        : edge.target === nodeId && (edge.targetHandle ?? null) === handleId
    );
    if (connectedEdges.length === 0) return;

    const connectedEdgeIds = new Set(connectedEdges.map((edge) => edge.id));
    queueCanvasChange();
    setEdges((currentEdges) =>
      currentEdges.filter((edge) => !connectedEdgeIds.has(edge.id))
    );
    if (selectedEdgeId && connectedEdgeIds.has(selectedEdgeId)) {
      setSelectedEdgeId(null);
      props.onSelectionChange?.(false);
    }
  };
  const pinHasConnections = pinMenu && (isDataPin(pinMenu.handleId) ? dataWires : edges).some(edge =>
    pinMenu.direction === "output"
      ? edge.source === pinMenu.nodeId && (edge.sourceHandle ?? null) === pinMenu.handleId
      : edge.target === pinMenu.nodeId && (edge.targetHandle ?? null) === pinMenu.handleId
  );
  const disconnectNodes = (ids: Set<string>) => {
    if (isReadOnly) return;
    let next: GraphSnapshot = { nodes, edges, editor: editorMetadata };
    for (const wire of editorMetadata?.dataConnections ?? []) {
      if (ids.has(wire.source) || ids.has(wire.target)) next = disconnectDataWire(next, wire.id);
    }
    next = repopulateConnectedObjectSplits(
      next,
      next.nodes.filter(node => node.type === "pack_object").map(node => node.id),
      (source, sourceKey) => resolveSplitSourceProperties(source, sourceKey, mcpToolsCache),
    );
    queueCanvasChange();
    setNodes(next.nodes);
    setEdges(next.edges.filter(edge => !ids.has(edge.source) && !ids.has(edge.target)));
    setEditorMetadata(next.editor);
  };
  // Tool outputs and Trigger payload fields are authored directly on their nodes.
  const commitOutputs = (next: GraphSnapshot, nodeId: string, schema: Record<string, unknown>) => {
    let updated: GraphSnapshot = {
      ...next,
      nodes: next.nodes.map(candidate => candidate.id === nodeId ? withEditableOutputs(candidate, schema) : candidate),
    };
    updated = repopulateConnectedObjectSplits(updated, [nodeId], getSplitSourceProperties);
    queueCanvasChange();
    setNodes(updated.nodes);
    setEditorMetadata(updated.editor);
  };
  const addOutput = (nodeId: string) => {
    const outputs = getEditableOutputs(nodes.find(candidate => candidate.id === nodeId));
    if (isReadOnly || !outputs) return;
    let key = "output";
    for (let suffix = 2; Object.hasOwn(outputs.schema, key); suffix += 1) key = `output_${suffix}`;
    commitOutputs({ nodes, edges, editor: editorMetadata }, nodeId, setSchemaOutput(outputs.schema, null, key, "string"));
    setOutputEditor({ nodeId, key });
  };
  const saveOutput = (nodeId: string, previousKey: string, name: string, type: string) => {
    const outputs = getEditableOutputs(nodes.find(candidate => candidate.id === nodeId));
    if (isReadOnly || !outputs) return "This node cannot be edited.";
    const key = name.trim();
    if (!key) return "Enter an output name.";
    if (key !== previousKey && Object.hasOwn(outputs.schema, key)) {
      return `An output named ${key} already exists.`;
    }
    if (key === previousKey && schemaTypeLabel(outputs.schema[previousKey]) === type) return null;
    commitOutputs(
      renameOutputPin({ nodes, edges, editor: editorMetadata }, nodeId, previousKey, key, outputs.field),
      nodeId,
      setSchemaOutput(outputs.schema, previousKey, key, type),
    );
    return null;
  };
  const deleteOutput = (nodeId: string, key: string) => {
    const outputs = getEditableOutputs(nodes.find(candidate => candidate.id === nodeId));
    if (isReadOnly || !outputs) return;
    commitOutputs(
      disconnectDataPins({ nodes, edges, editor: editorMetadata }, nodeId, [dataPinId(outputs.field, key)]),
      nodeId,
      removeSchemaOutput(outputs.schema, key),
    );
  };
  const pinMenuOutputs = pinMenu ? getEditableOutputs(nodes.find(node => node.id === pinMenu.nodeId)) : undefined;
  const pinMenuPin = parseDataPin(pinMenu?.handleId);
  const pinMenuOutputKey = pinMenuOutputs && pinMenuPin?.field === pinMenuOutputs.field ? pinMenuPin.key : undefined;
  const contextNode = nodeMenu ? nodes.find(node => node.id === nodeMenu.nodeId) : undefined;
  const contextNodes = nodeMenu ? nodes.filter(node => nodeMenu.nodeIds.has(node.id)) : [];
  const canCopyContextNodes = contextNodes.some(node => node.type !== "trigger");
  const contextHasConnections = nodeMenu && [...edges, ...(editorMetadata?.dataConnections ?? [])]
    .some(edge => nodeMenu.nodeIds.has(edge.source) || nodeMenu.nodeIds.has(edge.target));
  const nodeActions: NodeContextAction[] = contextNode && nodeMenu ? [
    { id: "rename", label: "Rename", icon: Pencil, disabled: isReadOnly,
      run: () => setRenamingNodeId(contextNode.id) },
    ...(contextNode.type === "tool" ? [{
      id: "edit-tool", label: "Edit tool", icon: Pencil,
      run: () => inspectNode(contextNode.id),
    }] : []),
    ...(contextNode.type === "mcp_node" ? [{
      id: "edit-server", label: "Edit MCP server", icon: Pencil,
      disabled: !serversList.some(server => server.id === contextNode.data.serverId),
      run: () => { void handleEditReferencedEntity("mcp-servers", contextNode.data.serverId); },
    }] : []),
    { id: "copy", label: "Copy", icon: Copy, shortcut: "⌘/Ctrl C", separator: true,
      disabled: !canCopyContextNodes, run: () => copySelection(nodeMenu.nodeIds) },
    { id: "duplicate", label: "Duplicate", icon: CopyPlus, shortcut: "⌘/Ctrl D",
      disabled: isReadOnly || !canCopyContextNodes, run: () => pasteSelection(true, nodeMenu.nodeIds) },
    { id: "disconnect", label: "Disconnect all", icon: Unplug, separator: true,
      disabled: isReadOnly || !contextHasConnections, run: () => disconnectNodes(nodeMenu.nodeIds) },
    { id: "delete", label: "Delete", icon: Trash2, destructive: true, separator: true,
      disabled: isReadOnly || contextNodes.some(node => node.type === "trigger"),
      description: contextNodes.some(node => node.type === "trigger") ? "Trigger nodes are required and cannot be deleted." : undefined,
      run: () => { void deleteElements({ nodes: contextNodes.map(node => ({ id: node.id })) }); } },
  ] : [];
  const nodeById = useMemo(
    () => new Map(nodes.map((node) => [node.id, node])),
    [nodes]
  );
  const renderedDataWires = useMemo(
    () =>
      dataWires.flatMap((wire) => {
        const sourcePin = portFor(wire.source, wire.sourceHandle);
        const targetPin = portFor(wire.target, wire.targetHandle);
        if (!sourcePin || !targetPin) return [];
        const availabilityIssue = dataConnectionAvailabilityIssueById.get(wire.id);
        const validationMessage = availabilityIssue
          ? describeDataConnectionAvailabilityIssue(availabilityIssue, nodes)
          : undefined;
        const ariaLabel = `Data connection ${nodeById.get(wire.source)?.data.label} to ${nodeById.get(wire.target)?.data.label}`;
        return [{
          ...wire,
          type: "dataBinding",
          selected: wire.id === selectedEdgeId,
          reconnectable: !isReadOnly,
          ariaRole: "button" as const,
          ariaLabel: validationMessage
            ? `${ariaLabel}. Invalid: ${validationMessage}`
            : ariaLabel,
          data: { validationMessage },
          style: { stroke: dataTypeColor(sourcePin.descriptor.label) },
        }];
      }),
    [
      dataConnectionAvailabilityIssueById,
      dataWires,
      isReadOnly,
      nodeById,
      nodes,
      portFor,
      selectedEdgeId,
    ]
  );

  return (
    <CanvasEditContext.Provider value={queueCanvasChange}>
    <BlueprintContext.Provider value={{ readOnly: isReadOnly, pins: getPins,
      connected: (id, pin) => {
        const endpoint = `${id}\u0000${dataPinId(pin.field, pin.key)}`;
        return pin.direction === "output"
          ? connectedDataPins.outputs.has(endpoint)
          : connectedDataPins.inputs.has(endpoint);
      },
      renamingNodeId, setRenamingNode: setRenamingNodeId,
      outputEditor, setOutputEditor, addOutput, saveOutput,
      menuNodeId: nodeMenu?.nodeId ?? null, openNodeMenu, openPinMenu,
      rename: (id, label) => handleNodeChange("label", label, id),
      bind: (id, pin, value) => {
        const node = nodeById.get(id);
        if (!node) return;
        handleNodeChange(pin.field, { ...((node.data[pin.field] ?? {}) as Record<string, unknown>), [pin.key]: value }, id);
      }, disconnect: disconnectPin,
      validate: (id, key, valid) => reportInputMappingValidity(`canvas-draft:${id}:${key}`, valid, { nodeId: id, nodeLabel: nodeById.get(id)?.data.label ?? id, inputKey: key }),
      inspect: inspectNode, status: id => props.activeNodeId === id ? "running" : undefined }}>
    <div
      ref={canvasRootRef}
      tabIndex={0}
      role="region"
      aria-label="Skill graph"
      onPointerDownCapture={() => { editGroupRef.current = crypto.randomUUID(); }}
      onKeyDownCapture={event => {
        const target = event.target as HTMLElement;
        if (target.closest("input,textarea,select,[contenteditable=true]")) return;
        editGroupRef.current = undefined;
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
          const nodeElement = target.closest<HTMLElement>(".react-flow__node");
          if (!nodeElement?.dataset.id) return;
          event.preventDefault();
          event.stopPropagation();
          const bounds = nodeElement.getBoundingClientRect();
          openNodeMenu(nodeElement.dataset.id, { x: bounds.left + bounds.width / 2, y: bounds.top + 24 });
        }
      }}
      onFocusCapture={event => { if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) editGroupRef.current = crypto.randomUUID(); }}
      onKeyDown={event => {
        if ((event.target as HTMLElement).closest("input,textarea,select,[contenteditable=true],[role=dialog]")) return;
        const modifier = event.metaKey || event.ctrlKey;
        const key = event.key.toLowerCase();
        let command: (() => void) | undefined;
        if (modifier && key === "s" && props.onSave) command = props.onSave;
        else if (modifier && key === "z") command = () => restoreHistory(event.shiftKey ? "redo" : "undo");
        else if (modifier && key === "y") command = () => restoreHistory("redo");
        else if (modifier && key === "c") command = copySelection;
        else if (modifier && key === "v") command = () => pasteSelection();
        else if (modifier && key === "d") command = () => pasteSelection(true);
        else if (modifier && key === "k") command = () => openActionMenu();
        else if (!modifier && key === "f") command = fitGraph;
        else if (key === "escape") command = closeActionMenu;
        if (command) { event.preventDefault(); event.stopPropagation(); editGroupRef.current = undefined; command(); }
      }}
      className={
        isFullScreen
          ? "fixed inset-0 z-[100] flex bg-white outline-none"
          : "relative h-full min-h-[28rem] w-full min-w-0 overflow-hidden rounded-xl bg-slate-50 outline-none"
      }
    >
      <div
        className="absolute inset-0 z-0"
        onMouseMoveCapture={
          connectionDrag
            ? (event) => updateConnectionDropTarget(event.nativeEvent)
            : undefined
        }
        onTouchMoveCapture={
          connectionDrag
            ? (event) => updateConnectionDropTarget(event.nativeEvent)
            : undefined
        }
      >
        <ReactFlow
          connectionLineComponent={BlueprintConnectionLine}
          nodes={renderedNodes}
          edges={[...edges.map(edge => ({
            ...edge,
            animated: false,
            ariaRole: "button" as const,
            ariaLabel: `Execution connection ${nodeById.get(edge.source)?.data.label} to ${nodeById.get(edge.target)?.data.label}`,
            style: {
              ...edge.style,
              stroke: hoveredNodeId && (edge.source === hoveredNodeId || edge.target === hoveredNodeId) ? "#6366f1" : "#94a3b8",
            },
          })), ...renderedDataWires]}
          onNodesChange={isReadOnly ? undefined : handleNodesChange}
          onEdgesChange={isReadOnly ? undefined : handleEdgesChange}
          onConnect={isReadOnly ? undefined : onConnect}
          isValidConnection={connection =>
            !isReadOnly && connectionProblem(connection) === null
          }
          onReconnect={isReadOnly ? undefined : (oldEdge, connection) => {
            if (isDataWire(oldEdge.id) !== isDataPin(connection.sourceHandle)) return;
            onConnect(connection, oldEdge.id);
          }}
          onPaneContextMenu={event => { event.preventDefault(); openActionMenu({ x: event.clientX, y: event.clientY }); }}
          onEdgeContextMenu={event => { event.preventDefault(); openActionMenu({ x: event.clientX, y: event.clientY }); }}
          onNodeContextMenu={(event, node) => { event.preventDefault(); event.stopPropagation(); openNodeMenu(node.id, { x: event.clientX, y: event.clientY }); }}
          onNodeMouseEnter={(_, node) => setHoveredNodeId(node.id)}
          onNodeMouseLeave={() => setHoveredNodeId(null)}
          onConnectStart={isReadOnly ? undefined : onConnectStart}
          onConnectEnd={isReadOnly ? undefined : onConnectEnd}
          onBeforeDelete={isReadOnly ? undefined : handleBeforeDelete}
          onNodeDragStart={isReadOnly ? undefined : onNodeDragStart}
          onNodeDragStop={isReadOnly ? undefined : onNodeDragStop}
          nodesDraggable={!isReadOnly}
          nodesConnectable={!isReadOnly}
          edgesReconnectable={!isReadOnly}
          elementsSelectable={true}
          deleteKeyCode={["Backspace", "Delete"]}
          nodeTypes={nodeTypes}
          elevateEdgesOnSelect={false}
          edgeTypes={edgeTypes}
          onNodeClick={(_, node) => {
            setActionMenu(null);
            const serverId = node.data.serverId;
            if (
              node.type === "mcp_node" &&
              typeof serverId === "string"
            ) {
              setFailedMcpToolLoadServerIds((previous) => {
                if (!previous.has(serverId)) return previous;
                const next = new Set(previous);
                next.delete(serverId);
                return next;
              });
            }
            setSelectedNodeId(node.id);
            setSelectedEdgeId(null);
            props.onSelectionChange?.(true);
          }}
          onEdgeClick={(_, edge) => {
            setActionMenu(null);
            setSelectedEdgeId(edge.id);
            setSelectedNodeId(null);
            props.onSelectionChange?.(true);
          }}
          onPaneClick={() => {
            if (suppressNextPaneClickRef.current) {
              suppressNextPaneClickRef.current = false;
              return;
            }
            setActionMenu(null);
            canvasRootRef.current?.focus();
            setSelectedNodeId(null);
            setSelectedEdgeId(null);
            props.onSelectionChange?.(false);
          }}
          snapToGrid={true}
          snapGrid={SNAP_GRID}
          nodeClickDistance={NODE_CLICK_DISTANCE}
          nodeDragThreshold={NODE_DRAG_THRESHOLD}
          defaultEdgeOptions={{
            type: "shiftEdge",
          }}
          minZoom={0.1}
          maxZoom={4}
          ariaLabelConfig={{ "controls.fitView.ariaLabel": "Fit View (F)" }}
          defaultViewport={
            props.initialData?.viewport ?? DEFAULT_CANVAS_VIEWPORT
          }
        >
          <Background gap={20} size={1} color="#cbd5e1" />
          <Controls
            position="bottom-left"
            style={{ margin: "16px" }}
            className="bg-white border-slate-200 shadow-sm rounded-lg overflow-hidden"
            fitViewOptions={{ nodes, padding: 0.25, duration: 200 }}
            showInteractive={false}
          >
            <ControlButton
              aria-label="Undo (⌘/Ctrl Z)"
              title="Undo (⌘/Ctrl Z)"
              disabled={isReadOnly || !historyRef.current.canUndo}
              style={{ pointerEvents: "auto" }}
              onClick={() => restoreHistory("undo")}
            >
              <HistoryArrowIcon direction="undo" />
            </ControlButton>
            <ControlButton
              aria-label="Redo (⌘/Ctrl ⇧ Z)"
              title="Redo (⌘/Ctrl ⇧ Z)"
              disabled={isReadOnly || !historyRef.current.canRedo}
              style={{ pointerEvents: "auto" }}
              onClick={() => restoreHistory("redo")}
            >
              <HistoryArrowIcon direction="redo" />
            </ControlButton>
            <InteractivityControl />
          </Controls>
        </ReactFlow>
      </div>

      {nodeMenu && contextNode && <NodeContextMenu key={nodeMenu.nodeId} x={nodeMenu.x} y={nodeMenu.y}
        actions={nodeActions} onClose={closeNodeMenu} />}
      {pinMenu && <NodeContextMenu label="Pin actions" x={pinMenu.x} y={pinMenu.y}
        onClose={closePinMenu}
        actions={[{
          id: "disconnect", label: "Disconnect", icon: Unplug,
          disabled: isReadOnly || !pinHasConnections,
          run: () => disconnectPin(pinMenu.nodeId, pinMenu.direction, pinMenu.handleId),
        }, ...(pinMenuOutputKey !== undefined ? [{
          id: "edit-output", label: "Edit output", icon: Pencil, separator: true, disabled: isReadOnly,
          run: () => setOutputEditor({ nodeId: pinMenu.nodeId, key: pinMenuOutputKey }),
        }, {
          id: "remove-output", label: "Remove output", icon: Trash2, destructive: true, disabled: isReadOnly,
          run: () => deleteOutput(pinMenu.nodeId, pinMenuOutputKey),
        }] : [])]} />}

      {actionMenu?.connectionPreview && <PendingConnectionLine preview={actionMenu.connectionPreview} />}
      {actionMenu && <CanvasActionMenu x={actionMenu.x} y={actionMenu.y}
        horizontalAnchor={actionMenu.createdNodeAnchor === "top-right" ? "right" : "left"}
        onClose={closeActionMenu}
        actions={creationActions} />}

      {/* Floating Node Inspector Card */}
      <WorkspaceOverlayPanel isOpen={Boolean(selectedNode)}>
        {/* Inspector Header */}
        <div className="p-4 border-b border-slate-200/80 bg-slate-50/50 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Settings2 className="w-4 h-4 text-violet-500" />
            <h2 className="app-section-title">Node Configuration</h2>
          </div>
          <div className="flex items-center gap-1">
            {!isReadOnly && selectedNode?.type !== "trigger" && (
              <button
                onClick={deleteSelected}
                className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-md transition-colors"
                title="Delete Selected"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <div className="w-px h-4 bg-slate-200 mx-1"></div>
            <button
              onClick={() => {
                setSelectedNodeId(null);
                setSelectedEdgeId(null);
                props.onSelectionChange?.(false);
              }}
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/50 rounded-md transition-colors"
              title="Close Inspector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="app-scrollbar flex-1 overflow-y-auto bg-white/50 p-4 sm:p-5">
          {selectedNode ? (
            <div className="space-y-6 animate-in fade-in">
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="app-label text-slate-500">Node Label</label>
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={selectedNode.data.label as string}
                    onChange={(e) => handleNodeChange("label", e.target.value)}
                    className={`w-full p-2 type-code border rounded outline-none ${
                      isReadOnly
                        ? "bg-slate-100 cursor-not-allowed border-slate-200 text-slate-500"
                        : "border-slate-300 focus:border-slate-500 text-slate-900 bg-white"
                    }`}
                  />
                </div>

                {activeServer && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleEditReferencedEntity(
                        "mcp-servers", activeServer.id
                      )
                    }
                    className="type-ui flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 font-semibold text-emerald-700 transition-colors hover:border-emerald-300 hover:bg-emerald-100"
                    title="Edit this MCP server"
                  >
                    <Pencil className="h-4 w-4" />
                    Edit MCP Server
                  </button>
                )}

                {selectedBranchData && (
                  <div className="space-y-5 border-t border-slate-100 pt-4">
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <h3 className="app-section-title">Routes</h3>
                          <span className="type-ui shrink-0 whitespace-nowrap rounded-full border border-fuchsia-200 bg-fuchsia-50 px-2 py-0.5 text-[10px] font-semibold text-fuchsia-700">
                            First match runs
                          </span>
                        </div>
                        {!isReadOnly && <button type="button" onClick={() => {
                          const fallbackIndex = selectedBranchData.routes.findIndex(route => route.fallback);
                          const route = {
                            id: crypto.randomUUID(),
                            label: `Route ${selectedBranchData.routes.filter(candidate => !candidate.fallback).length + 1}`,
                            criterion: [],
                          };
                          const routes = [...selectedBranchData.routes];
                          routes.splice(fallbackIndex < 0 ? routes.length : fallbackIndex, 0, route);
                          updateBranchData({ ...selectedBranchData, routes });
                        }} className="type-ui inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-fuchsia-200 bg-fuchsia-50 px-3 py-1.5 text-xs font-semibold text-fuchsia-700 shadow-sm transition-colors hover:border-fuchsia-300 hover:bg-fuchsia-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-300 focus-visible:ring-offset-2"><Plus className="h-3.5 w-3.5" /> Add route</button>}
                      </div>
                      {selectedBranchData.routes.map((route, index) => {
                        const conditionalRoutes = selectedBranchData.routes.filter(candidate => !candidate.fallback);
                        const conditionalIndex = conditionalRoutes.findIndex(candidate => candidate.id === route.id);
                        return <div key={route.id} className="space-y-3 rounded-lg border border-fuchsia-100 bg-fuchsia-50/40 p-3">
                          <div className="flex items-center gap-2">
                            <input aria-label="Path Selector route name" disabled={isReadOnly} value={route.label}
                              onChange={event => updateBranchData({
                                ...selectedBranchData,
                                routes: selectedBranchData.routes.map(candidate => candidate.id === route.id
                                  ? { ...candidate, label: event.target.value }
                                  : candidate),
                              })}
                              className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2 py-1.5 text-sm font-medium" />
                            {route.fallback && <span className="type-ui shrink-0 whitespace-nowrap rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                              Only if none match
                            </span>}
                            {!route.fallback && !isReadOnly && <>
                              <button type="button" aria-label={`Move ${route.label} up`} disabled={conditionalIndex <= 0} onClick={() => {
                                const routes = [...selectedBranchData.routes];
                                [routes[index - 1], routes[index]] = [routes[index], routes[index - 1]];
                                updateBranchData({ ...selectedBranchData, routes });
                              }} className="rounded p-1 text-slate-500 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                              <button type="button" aria-label={`Move ${route.label} down`} disabled={conditionalIndex < 0 || conditionalIndex >= conditionalRoutes.length - 1} onClick={() => {
                                const routes = [...selectedBranchData.routes];
                                [routes[index], routes[index + 1]] = [routes[index + 1], routes[index]];
                                updateBranchData({ ...selectedBranchData, routes });
                              }} className="rounded p-1 text-slate-500 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                              <button type="button" aria-label={`Remove route ${route.label}`} disabled={conditionalRoutes.length <= 1} onClick={() => updateBranchData({
                                ...selectedBranchData,
                                routes: selectedBranchData.routes.filter(candidate => candidate.id !== route.id),
                              }, { removeRouteIds: [route.id] })} className="rounded p-1 text-slate-400 hover:text-red-600 disabled:opacity-30"><Trash2 className="h-4 w-4" /></button>
                            </>}
                          </div>
                          {!route.fallback && <BranchTemplateEditor
                                label="Choose when"
                                value={route.criterion}
                                inputs={selectedBranchData.inputs}
                                readOnly={isReadOnly}
                                placeholder="Describe when this route should be selected."
                                onChange={criterion => updateBranchData({
                                  ...selectedBranchData,
                                  routes: selectedBranchData.routes.map(candidate => candidate.id === route.id
                                    ? { ...candidate, criterion }
                                    : candidate),
                                })}
                              />}
                        </div>;
                      })}
                    </div>
                  </div>
                )}

                {/* MCP NODE INSPECTOR */}
                {selectedNode.type === "mcp_node" && (
                  <>
                    {!activeServer && (
                      <div
                        data-testid="mcp-node-missing-reference"
                        className="rounded-[14px] border border-dashed border-emerald-100 bg-emerald-50/50 px-3 py-4 text-sm text-emerald-700/80"
                      >
                        Referenced MCP server is unavailable.
                      </div>
                    )}

                    <div className="pt-4 border-t border-slate-100 space-y-3">
                      <label className="app-label text-slate-500">
                        Select External Action
                      </label>
                      {isLoadingMcp ? (
                        <div className="type-body flex items-center gap-2 text-slate-500">
                          <Loader2 className="w-4 h-4 animate-spin" /> Fetching
                          Server Tools...
                        </div>
                      ) : availableMcpTools.length === 0 ? (
                        <p className="type-body text-slate-400 italic">
                          No tools found on this server.
                        </p>
                      ) : (
                        <select
                          data-testid="mcp-node-tool-select"
                          disabled={isReadOnly}
                          value={(selectedNode.data.toolName as string) || ""}
                          onChange={(e) => {
                            clearNodeInputMappingValidity(selectedNode.id);
                            handleNodeChange("toolName", e.target.value);
                            handleNodeChange("input_mapping", {}); // reset mappings
                          }}
                          className={`w-full p-2.5 type-body border rounded outline-none ${
                            isReadOnly
                              ? "bg-slate-100 cursor-not-allowed border-slate-200 text-slate-500"
                              : "border-slate-300 focus:border-slate-500 bg-white"
                          }`}
                        >
                          <option value="">-- Choose an action --</option>
                          {availableMcpTools.map((t) => (
                            <option key={t.name} value={t.name}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      )}
                      {selectedMcpToolDef && (
                        <p className="type-body text-slate-500 leading-tight bg-slate-50 p-2 rounded border border-slate-100">
                          {selectedMcpToolDef.description}
                        </p>
                      )}
                    </div>

                    <div className="pt-4 border-t border-emerald-100 space-y-3">
                      <div className="flex items-center gap-2 text-emerald-700 mb-2">
                        <Database className="w-4 h-4" />
                        <h3 className="app-section-title">MCP Headers</h3>
                      </div>

                      {selectedMcpCustomHeaders.length > 0 ? (
                        <div className="space-y-2">
                          {selectedMcpCustomHeaders.map((header) => (
                            <div
                              key={`mcp-node-config-header-${header.key}`}
                              className="flex items-center justify-between gap-3 rounded-[14px] border border-emerald-100 bg-emerald-50 px-3 py-2 text-emerald-700"
                            >
                              <div className="flex min-w-0 items-center gap-2 type-code">
                                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                                <span
                                  className="truncate font-semibold"
                                  title={header.key}
                                >
                                  {header.key}
                                </span>
                              </div>
                              <span className="shrink-0 rounded-full border border-emerald-200 bg-white/70 px-2 py-0.5 type-ui text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                                {header.required === false
                                  ? "Optional"
                                  : "Required"}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="rounded-[14px] border border-dashed border-emerald-100 bg-emerald-50/50 px-3 py-4 text-center type-body text-sm text-emerald-700/80">
                          No MCP headers required by this server.
                        </div>
                      )}
                    </div>

                  </>
                )}

                {selectedNode.type === "tool" && !activeTool && (
                  <div
                    data-testid="tool-node-missing-reference"
                    className="rounded-[14px] border border-dashed border-amber-100 bg-amber-50/60 px-3 py-4 text-sm text-amber-700/80"
                  >
                    Referenced tool is unavailable. Create a replacement definition to repair this node.
                    {!isReadOnly && <button type="button" className="mt-2 underline" onClick={() => handleNodeChange("tool", {
                      name: selectedNode.data.label, description: "", prompt_template: "", input_schema: {}, output_schema: {},
                    })}>Create Tool definition</button>}
                  </div>
                )}

                {/* LLM TOOL INSPECTOR */}
                {selectedNode.type === "tool" && activeTool && (
                  <>
                    <ToolDefinitionEditor key={selectedNode.id} tool={activeTool} readOnly={isReadOnly}
                      onChange={tool => handleNodeChange("tool", tool)} />
                    <div className="space-y-3 border-t border-slate-100 pt-4">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" disabled={isReadOnly} checked={Boolean(selectedNode.data.model)}
                          onChange={event => handleNodeChange("model", event.target.checked
                            ? createDefaultModelConfig(props.skillModel) : null)} />
                        Override Skill model
                      </label>
                      {isReadOnly ? <p className="app-form-helper">Model: {resolveModelId(selectedNode.data.model?.model_name || props.skillModel?.model_name || "")} · Reasoning: {selectedNode.data.model?.reasoning_effort || props.skillModel?.reasoning_effort}</p> : selectedNode.data.model ? <ModelConfigSelector value={selectedNode.data.model} disabled={isReadOnly}
                        variant="compact" modelLabel="Tool model" reasoningLabel="Tool reasoning level"
                        onChange={model => handleNodeChange("model", model)} />
                        : <p className="app-form-helper">Inherits {resolveModelId(props.skillModel?.model_name || createDefaultModelConfig().model_name)} and its reasoning settings from the Skill.</p>}
                    </div>
                  </>
                )}

                {selectedNode.type === "trigger" && (
                  <>
                    <div className="space-y-3">
                      <div className="flex items-center gap-2 text-emerald-700 mb-2">
                        <Database className="w-4 h-4" />
                        <h3 className="app-section-title">MCP Headers</h3>
                      </div>

                      {selectedTriggerCustomMcpHeaders.length > 0 ? (
                        <div className="space-y-2">
                          {selectedTriggerCustomMcpHeaders.map((header) => (
                            <div
                              key={`trigger-config-mcp-header-${header.key}`}
                              className="flex items-center justify-between gap-3 rounded-[14px] border border-emerald-100 bg-emerald-50 px-3 py-2 text-emerald-700"
                            >
                              <div className="flex min-w-0 items-center gap-2 type-code">
                                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                                <span
                                  className="truncate font-semibold"
                                  title={header.key}
                                >
                                  {header.key}
                                </span>
                              </div>
                              <span className="shrink-0 rounded-full border border-emerald-200 bg-white/70 px-2 py-0.5 type-ui text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                                {header.required === false
                                  ? "Optional"
                                  : "Required"}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="rounded-[14px] border border-dashed border-emerald-100 bg-emerald-50/50 px-3 py-4 text-center type-body text-sm text-emerald-700/80">
                          No MCP headers required by the current graph.
                        </div>
                      )}
                    </div>

                  </>
                )}

                {selectedNode.type === "constant_value" && (
                  <div className="space-y-4">
                    <p className="text-sm text-slate-500">Create a reusable string, number, boolean, or object value.</p>
                    <label className="block space-y-1.5">
                      <span className="app-label text-slate-500">Value Type</span>
                      <select aria-label="Value type" disabled={isReadOnly} value={selectedConstantData!.value_type}
                        onChange={event => {
                          const value_type = event.target.value as UtilityValueType;
                          reportInputMappingValidity(`constant-value:${selectedNode.id}:value`, true);
                          updateUtilityValueData({ ...selectedConstantData!, value_type, value: defaultUtilityValue(value_type) }, { disconnectOutput: true });
                        }}
                        className="w-full rounded border border-slate-300 bg-white p-2 type-body outline-none focus:border-slate-500 disabled:bg-slate-100">
                        {UTILITY_VALUE_TYPES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select>
                    </label>
                    <ConstantValueEditor
                      key={selectedConstantData!.value_type}
                      inputKey="value"
                      value={selectedConstantData!.value}
                      kind={selectedConstantData!.value_type}
                      disabled={isReadOnly} autoFocus={false} testId="constant-value"
                      onAutoFocusComplete={() => {}}
                      onValidityChange={valid => reportInputMappingValidity(`constant-value:${selectedNode.id}:value`, valid, { nodeId: selectedNode.id, nodeLabel: selectedNode.data.label, inputKey: "value" })}
                      onChange={value => updateUtilityValueData({ ...selectedConstantData!, value })}
                    />
                  </div>
                )}

                {selectedNode.type === "build_array" && (
                  <div className="space-y-4">
                    <p className="text-sm text-slate-500">Connect values to Add input to assemble them into an ordered array. The first connection sets the item type, and disconnecting a value removes its named input.</p>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                      <span className="app-label text-slate-500">Item type</span>
                      <p className="mt-1 type-code text-slate-700">{selectedBuildArrayData!.item_type ?? "Set by first input"}</p>
                    </div>
                    <div className="space-y-2">
                      {selectedBuildArrayData!.items.map((item, index) => (
                        <div key={item.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                          <div className="flex items-center gap-2">
                            <span className="type-code flex-1 font-semibold text-slate-600">{item.name}</span>
                            {!isReadOnly && <>
                              <button type="button" title="Move item up" aria-label={`Move item ${index + 1} up`} disabled={index === 0}
                                onClick={() => { const items = [...selectedBuildArrayData!.items]; [items[index - 1], items[index]] = [items[index], items[index - 1]]; updateUtilityValueData({ ...selectedBuildArrayData!, items }); }}
                                className="p-1 text-slate-400 hover:text-violet-600 disabled:opacity-30"><ArrowUp className="h-3.5 w-3.5" /></button>
                              <button type="button" title="Move item down" aria-label={`Move item ${index + 1} down`} disabled={index === selectedBuildArrayData!.items.length - 1}
                                onClick={() => { const items = [...selectedBuildArrayData!.items]; [items[index], items[index + 1]] = [items[index + 1], items[index]]; updateUtilityValueData({ ...selectedBuildArrayData!, items }); }}
                                className="p-1 text-slate-400 hover:text-violet-600 disabled:opacity-30"><ArrowDown className="h-3.5 w-3.5" /></button>
                            </>}
                          </div>
                        </div>
                      ))}
                      {selectedBuildArrayData!.items.length === 0 && <p className="rounded border border-dashed border-slate-200 p-3 text-center text-xs text-slate-500">Connect the first value to Add input.</p>}
                    </div>
                  </div>
                )}

                {selectedNode.type === "split_object" && (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-500">Connect an object to automatically expose each of its properties as an output. Connect execution directly from the object producer to its consumers.</p>
                  </div>
                )}
                {selectedNode.type === "pack_object" && (
                  <div className="space-y-3">
                    <p className="text-sm text-slate-500">Connect values to Add input to combine them as named properties of one object. Disconnecting a value removes its property.</p>
                  </div>
                )}
                {selectedNode.type === "file_export" && (
                  <div className="space-y-4">
                    <p className="text-sm text-slate-500">Connect values to Add content to include multiple named variables in the file. Disconnecting a value removes its input. Connect the output to a Response file export pin. The output key defaults to file; rename the node to change it.</p>
                    <label className="block space-y-1 type-ui">
                      <span>Format</span>
                      <select aria-label="File export format" disabled={isReadOnly} value={selectedNode.data.format ?? "pdf"}
                        onChange={event => handleNodeChange("format", event.target.value)} className="w-full rounded border border-slate-300 bg-white p-2">
                        <option value="pdf">PDF Document (.pdf)</option>
                        <option value="csv">CSV Data (.csv)</option>
                        <option value="txt">Plain Text (.txt)</option>
                        <option value="md">Markdown (.md)</option>
                      </select>
                    </label>
                    {(selectedNode.data.format ?? "pdf") === "pdf" && <p className="text-sm text-slate-500">Text content is rendered as Markdown. Objects and arrays use a fixed layout: a heading or bold label per field, and a bullet list per list of values.</p>}
                  </div>
                )}

                {selectedNode.type === "response" && (
                  <>
                    <p className="text-sm text-slate-500">Connect values to Add input to include them as named fields in the response. Disconnecting a value removes its input. The response returns the connected values exactly; to reformat them, add a Tool step before the Response.</p>
                  </>
                )}

                {selectedNode.type === "interrupt" && (
                  <>
                    <div className="pt-4 border-t border-slate-100 space-y-3">
                      <p className="type-body text-slate-500 leading-tight mb-1">
                        Write the message shown while the run waits for human input. Connect values to Add input, then insert them; they are filled in when the run pauses.
                      </p>
                      <BranchTemplateEditor
                        label="Prompt"
                        value={getInterruptPromptSegments(selectedNode.data)}
                        inputs={selectedNode.data.inputs ?? []}
                        readOnly={isReadOnly}
                        placeholder="e.g. Approve, reject, or request a revision of this draft."
                        onChange={prompt => handleNodeChange("prompt", prompt)}
                      />
                    </div>

                    <div className="pt-4 border-t border-slate-100 space-y-3">
                      <div className="flex items-center gap-2 text-orange-600 mb-2">
                        <ArrowRightLeft className="w-4 h-4" />
                        <h3 className="app-section-title">Memory Output</h3>
                      </div>
                      <div className="flex flex-col gap-1.5 p-2.5 bg-slate-50 rounded-lg border border-slate-200">
                        <span className="app-label text-slate-500">
                          Human feedback is saved to memory using this node
                          label.
                        </span>
                        <span className="type-code font-semibold text-slate-700">
                          {selectedInterruptMemoryKey}
                        </span>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </WorkspaceOverlayPanel>
    </div>
    </BlueprintContext.Provider>
    </CanvasEditContext.Provider>
  );
});

CanvasEditor.displayName = "CanvasEditor";

export const OrchestrationCanvas = forwardRef<
  OrchestrationCanvasRef,
  OrchestrationCanvasProps
>((props, ref) => {
  return (
    <ReactFlowProvider>
      <CanvasEditor ref={ref} {...props} />
    </ReactFlowProvider>
  );
});

OrchestrationCanvas.displayName = "OrchestrationCanvas";

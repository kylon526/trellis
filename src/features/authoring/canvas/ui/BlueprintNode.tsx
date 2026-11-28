import { createContext, useContext, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { Handle, Position, getBezierPath, type ConnectionLineComponentProps, useConnection, useNodeConnections, useUpdateNodeInternals, type NodeProps, type Node } from "@xyflow/react";
import { Ellipsis } from "lucide-react";
import { dataPinId, dataTypeColor, isDataPin } from "../data-connections";
import type { CanvasNodeType, ManifestNode, NodeInputMappingValue } from "@/src/features/authoring";
import { branchRouteHandle, getEditableOutputs, OUTPUT_PIN_TYPES, schemaTypeLabel } from "@/src/features/authoring";
import { CANVAS_NODE_THEMES } from "./canvasNodeTheme";
import type { NodeInputTypeDescriptor } from "./NodeInputMappingEditor";

import styles from "./BlueprintNode.module.css";

const TITLE_DOUBLE_CLICK_DELAY_MS = 300;
const PIN_STYLE = { width: 16, height: 16, transform: "translateY(-50%)" };
const PIN_INSET = 8;
// Header line (20px) + vertical padding (16px) + border (1px) + half the execution row (16px).
export const BLUEPRINT_EXECUTION_PIN_Y_OFFSET = 53;

const suppressAltClick = (event: ReactMouseEvent) => {
  if (event.button !== 0 || !event.altKey) return false;
  event.preventDefault();
  event.stopPropagation();
  return true;
};

const disconnectOnAltClick = (
  event: ReactMouseEvent,
  disconnect: () => void
) => {
  if (!suppressAltClick(event)) return;
  disconnect();
};

function ExecutionPin({ id, direction, isConnectable, handleId = null, label }: { id: string; direction: "input" | "output"; isConnectable: boolean; handleId?: string | null; label?: string }) {
  const editor = useContext(BlueprintContext)!;
  const connections = useNodeConnections({ handleType: direction === "input" ? "target" : "source" });
  // Execution pins are unnamed; named data pins must not affect their fill.
  const connected = connections.some(connection =>
    (direction === "input" ? connection.targetHandle : connection.sourceHandle) === handleId
  );
  return <Handle type={direction === "input" ? "target" : "source"}
    id={handleId ?? undefined}
    position={direction === "input" ? Position.Left : Position.Right}
    isConnectable={isConnectable} aria-label={label ?? `Execution ${direction}`}
    title={label}
    onMouseDownCapture={event => disconnectOnAltClick(event, () => editor.disconnect(id, direction, handleId))}
    onClickCapture={suppressAltClick}
    onContextMenu={event => {
      event.preventDefault();
      event.stopPropagation();
      editor.openPinMenu(id, direction, handleId, { x: event.clientX, y: event.clientY });
    }}
    className="!rounded-none !border-0 !bg-transparent text-slate-600"
    style={{ ...PIN_STYLE, [direction === "input" ? "left" : "right"]: PIN_INSET }}>
    <svg viewBox="0 0 16 16" className="pointer-events-none h-full w-full" aria-hidden="true">
      <path d="M 2 1 H 8 L 14 8 L 8 15 H 2 Z" fill={connected ? "currentColor" : "white"} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  </Handle>;
}

export interface BlueprintPin {
  key: string;
  label?: string;
  descriptor: NodeInputTypeDescriptor;
  direction: "input" | "output";
  field: "input_mapping" | "output_mapping" | "initialization_mapping";
  value?: NodeInputMappingValue;
  warning?: string;
  readOnly?: boolean;
  section?: "file_exports";
}

export const CanvasEditContext = createContext<() => void>(() => {});

export const BlueprintContext = createContext<{
  readOnly: boolean;
  renamingNodeId: string | null;
  setRenamingNode: (id: string | null) => void;
  menuNodeId: string | null;
  openNodeMenu: (id: string, point: { x: number; y: number }) => void;
  openPinMenu: (id: string, direction: "input" | "output", handleId: string | null, point: { x: number; y: number }) => void;
  pins: (id: string) => BlueprintPin[];
  rename: (id: string, label: string) => void;
  bind: (id: string, pin: BlueprintPin, value: NodeInputMappingValue) => void;
  validate: (id: string, key: string, valid: boolean) => void;
  inspect: (id: string) => void;
  status: (id: string) => string | undefined;
  connected: (id: string, pin: BlueprintPin) => boolean;
  disconnect: (id: string, direction: "input" | "output", handleId: string | null) => void;
  /** The node-authored output (Tool output or Trigger payload field) being edited inline. */
  outputEditor: { nodeId: string; key: string } | null;
  setOutputEditor: (editor: { nodeId: string; key: string } | null) => void;
  /** Adds a string output with a unique default name and opens it for editing. */
  addOutput: (id: string) => void;
  /** Returns a validation message, or null once the output is saved. */
  saveOutput: (id: string, previousKey: string, name: string, type: string) => string | null;
} | null>(null);

export function BlueprintConnectionLine({ fromNode, fromHandle, fromX, fromY, fromPosition, toX, toY, toPosition, connectionLineStyle }: ConnectionLineComponentProps) {
  const editor = useContext(BlueprintContext)!;
  const pin = editor.pins(fromNode.id).find(candidate => dataPinId(candidate.field, candidate.key) === fromHandle.id);
  const [path] = getBezierPath({ sourceX: fromX, sourceY: fromY, sourcePosition: fromPosition, targetX: toX, targetY: toY, targetPosition: toPosition });
  return <path className="react-flow__connection-path" d={path} fill="none"
    style={{ ...connectionLineStyle, strokeWidth: 2, strokeDasharray: "5 4", ...(pin ? { stroke: dataTypeColor(pin.descriptor.label) } : {}) }} />;
}

/** Edits an output's name and type in place of its pin label; commits on Enter or when focus leaves. */
function OutputFields({ id, outputKey, currentType }: { id: string; outputKey: string; currentType: string }) {
  const editor = useContext(BlueprintContext)!;
  const [name, setName] = useState(outputKey);
  const [type, setType] = useState(currentType);
  const [error, setError] = useState("");
  const closedRef = useRef(false);
  const close = () => { closedRef.current = true; editor.setOutputEditor(null); };
  const commit = (keepOpenOnError: boolean) => {
    if (closedRef.current) return;
    const problem = editor.saveOutput(id, outputKey, name, type);
    if (problem && keepOpenOnError) setError(problem);
    else close();
  };
  const [typeMenuOpen, setTypeMenuOpen] = useState(false);
  const typeMenuRef = useRef<HTMLDivElement>(null);
  const typeButtonRef = useRef<HTMLButtonElement>(null);
  const types: readonly string[] = OUTPUT_PIN_TYPES.includes(currentType as typeof OUTPUT_PIN_TYPES[number])
    ? OUTPUT_PIN_TYPES
    : [...OUTPUT_PIN_TYPES, currentType];
  const typeColor = dataTypeColor(type);
  const isArray = type.startsWith("array<");
  const focusTypeOption = (offset: number) => {
    const options = Array.from(typeMenuRef.current?.querySelectorAll<HTMLElement>("[role=menuitemradio]") ?? []);
    const current = options.indexOf(document.activeElement as HTMLElement);
    options[(current + offset + options.length) % options.length]?.focus();
  };
  useEffect(() => {
    if (typeMenuOpen) typeMenuRef.current?.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
  }, [typeMenuOpen]);
  // Mirrors the label span's box so editing never resizes the node. This wrapper is not
  // positioned, so the pin button, menu, and error anchor to the surrounding pin row.
  return <div className="nodrag nopan block whitespace-nowrap py-1 pl-4 pr-8 text-xs font-medium"
    onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}
    onClick={event => event.stopPropagation()}
    onKeyDown={event => {
      event.stopPropagation();
      if (typeMenuOpen) {
        if (event.key === "Escape") { setTypeMenuOpen(false); typeButtonRef.current?.focus(); }
        if (event.key === "ArrowDown") { event.preventDefault(); focusTypeOption(1); }
        if (event.key === "ArrowUp") { event.preventDefault(); focusTypeOption(-1); }
        return;
      }
      if (event.key === "Enter") { event.preventDefault(); commit(true); }
      if (event.key === "Escape") close();
    }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) commit(false); }}>
    <span className="relative block">
      <span aria-hidden="true" className="invisible block">{outputKey}</span>
      <input aria-label="Output name" autoFocus value={name} aria-invalid={error ? true : undefined}
        onFocus={event => event.currentTarget.select()}
        onChange={event => { setName(event.target.value); setError(""); }}
        className={`absolute inset-0 h-full w-full rounded-sm border-0 bg-white p-0 text-right text-xs font-medium outline-none ring-1 ${error ? "ring-red-400" : "ring-indigo-400"}`} />
    </span>
    {error && <p role="alert" className="absolute right-8 top-full z-20 mt-0.5 whitespace-nowrap rounded border border-red-200 bg-white px-1.5 py-0.5 text-[11px] font-normal text-red-600 shadow-sm">{error}</p>}
    <button ref={typeButtonRef} type="button" aria-label={`Output type: ${type}`} title={`${type} — click to change type`}
      aria-haspopup="menu" aria-expanded={typeMenuOpen}
      onClick={() => setTypeMenuOpen(open => !open)}
      className="absolute z-10 cursor-pointer p-0 outline-none transition-transform hover:scale-125 focus-visible:ring-2 focus-visible:ring-indigo-400"
      style={{
        ...PIN_STYLE,
        top: "50%",
        right: PIN_INSET,
        border: `2px solid ${typeColor}`,
        backgroundColor: "white",
        borderRadius: isArray ? 3 : "50%",
        boxShadow: `0 0 0 3px ${typeColor}33`,
      }} />
    {typeMenuOpen && <div ref={typeMenuRef} role="menu" aria-label="Output type"
      className="absolute right-0 top-full z-20 mt-1 min-w-36 rounded-md border border-slate-200 bg-white py-1 text-left shadow-lg">
      {types.map(option => <button key={option} type="button" role="menuitemradio" aria-checked={option === type}
        onClick={() => {
          setType(option);
          setTypeMenuOpen(false);
          typeButtonRef.current?.focus();
        }}
        className={`flex w-full items-center gap-2 px-2.5 py-1 text-xs outline-none hover:bg-slate-100 focus:bg-slate-100 ${option === type ? "font-semibold text-slate-900" : "text-slate-600"}`}>
        <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 border-2"
          style={{ borderColor: dataTypeColor(option), borderRadius: option.startsWith("array<") ? 2 : "50%" }} />
        {option}
      </button>)}
    </div>}
  </div>;
}

function AddOutputRow({ id }: { id: string }) {
  const editor = useContext(BlueprintContext)!;
  return <div className={`${styles.pinRow} relative flex min-h-7 min-w-0 items-center justify-end text-right`}>
    <button type="button" title="Add an output to this node"
      onPointerDown={event => event.stopPropagation()}
      onClick={event => { event.stopPropagation(); editor.addOutput(id); }}
      className="nodrag nopan block whitespace-nowrap rounded py-1 pl-4 pr-8 text-xs font-medium text-slate-400 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
      Add output
      <svg viewBox="0 0 16 16" aria-hidden="true" className="pointer-events-none absolute"
        style={{ ...PIN_STYLE, top: "50%", right: PIN_INSET }}>
        <circle cx="8" cy="8" r="6.75" pathLength="40" fill="white" stroke="currentColor" strokeWidth="2" strokeDasharray="3 2" />
        <path d="M 8 5 V 11 M 5 8 H 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </button>
  </div>;
}

function PinRow({ id, pin, onEdit, editingType }: { id: string; pin: BlueprintPin; onEdit?: () => void; editingType?: string }) {
  const editor = useContext(BlueprintContext)!;
  const typeColor = dataTypeColor(pin.descriptor.label);
  const connected = editor.connected(id, pin);
  const label = pin.label ?? pin.key;
  const tooltip = `${label} (${pin.descriptor.label}${pin.descriptor.optional ? ", optional" : ""})`;
  const handleId = dataPinId(pin.field, pin.key);
  // Like the node title: a single click inspects after a delay so a double-click can edit instead.
  const pendingInspectRef = useRef<number | null>(null);
  const cancelPendingInspect = () => {
    if (pendingInspectRef.current === null) return;
    window.clearTimeout(pendingInspectRef.current);
    pendingInspectRef.current = null;
  };
  useEffect(() => cancelPendingInspect, []);
  const connecting = useConnection(connection => connection.inProgress && isDataPin(connection.fromHandle.id));
  const dimmed = useConnection(connection =>
    connection.inProgress &&
    connection.isValid === true &&
    isDataPin(connection.fromHandle.id) &&
    connection.fromHandle.nodeId !== id &&
    connection.toHandle?.nodeId === id &&
    isDataPin(connection.toHandle.id) &&
    connection.toHandle.id !== handleId
  );
  const dropState = useConnection(connection => {
    if (!connection.inProgress || !isDataPin(connection.fromHandle.id) || connection.toHandle?.nodeId !== id || connection.toHandle.id !== handleId) return undefined;
    return connection.isValid ? "valid" : "invalid";
  });
  return <div data-connecting={connecting && !editor.readOnly} data-drop-state={dropState}
    style={{ opacity: dimmed ? 0.35 : 1 }}
    className={`${styles.pinRow} relative flex min-h-7 min-w-0 items-center ${pin.direction === "output" ? "justify-end text-right" : "text-left"}`}>
    <Handle className={styles.dataPin} data-label={label} id={handleId} type={pin.direction === "input" ? "target" : "source"}
      position={pin.direction === "input" ? Position.Left : Position.Right}
      isConnectable={!editor.readOnly} role="button" tabIndex={-1}
      aria-label={`${pin.direction === "input" ? "Input" : "Output"} ${label}`}
      title={`${tooltip} — drag to connect`}
      onMouseDownCapture={event => disconnectOnAltClick(event, () => editor.disconnect(id, pin.direction, dataPinId(pin.field, pin.key)))}
      onClickCapture={suppressAltClick}
      onContextMenu={event => {
        event.preventDefault();
        event.stopPropagation();
        editor.openPinMenu(id, pin.direction, handleId, { x: event.clientX, y: event.clientY });
      }}
      style={{
        ...PIN_STYLE,
        [pin.direction === "input" ? "left" : "right"]: PIN_INSET,
        border: pin.descriptor.optional ? 0 : `2px solid ${typeColor}`,
        backgroundColor: connected && !pin.descriptor.optional ? typeColor : "white",
        backgroundOrigin: "padding-box",
        backgroundClip: "padding-box",
        borderRadius: pin.descriptor.isArray ? 3 : "50%",
      }}>
      {pin.descriptor.optional && <svg viewBox="0 0 16 16" className="pointer-events-none h-full w-full" aria-hidden="true">
        {pin.descriptor.isArray
          ? <rect x="1.25" y="1.25" width="13.5" height="13.5" rx="2" pathLength="40"
            fill="white" stroke={typeColor} strokeWidth="2.5" strokeDasharray="3 2" />
          : <circle cx="8" cy="8" r="6.75" pathLength="40"
            fill="white" stroke={typeColor} strokeWidth="2.5" strokeDasharray="3 2" />}
        {connected && <circle cx="8" cy="8" r="3" fill={typeColor} />}
      </svg>}
    </Handle>
    {editingType !== undefined
      ? <OutputFields id={id} outputKey={pin.key} currentType={editingType} />
      : <span className={`block whitespace-nowrap py-1 text-xs font-medium ${pin.direction === "input" ? "pl-8 pr-4" : "pl-4 pr-8"}`}
        title={onEdit ? `${tooltip} — double-click to edit` : tooltip}
        onClick={onEdit && (event => {
          event.stopPropagation();
          cancelPendingInspect();
          if (event.detail > 1) return;
          pendingInspectRef.current = window.setTimeout(() => {
            pendingInspectRef.current = null;
            editor.inspect(id);
          }, TITLE_DOUBLE_CLICK_DELAY_MS);
        })}
        onDoubleClick={onEdit && (event => { event.stopPropagation(); cancelPendingInspect(); onEdit(); })}>
        {label}
      </span>}
    {dropState && <span role="status" className="sr-only">{dropState === "valid" ? `Release to connect ${label}` : `Cannot connect ${label}`}</span>}
  </div>;
}

export function BlueprintNode({ id, data, type, selected, isConnectable }: NodeProps<Node<ManifestNode["data"]>>) {
  const editor = useContext(BlueprintContext)!;
  const renaming = editor.renamingNodeId === id;
  const pendingTitleInspectRef = useRef<number | null>(null);
  const titlePointerOriginRef = useRef<{ x: number; y: number } | null>(null);
  const titleWasDraggedRef = useRef(false);
  const updateNodeInternals = useUpdateNodeInternals();
  const theme = CANVAS_NODE_THEMES[type as CanvasNodeType];
  const status = editor.status(id);
  const pins = editor.pins(id);
  const fileExportPins = pins.filter(pin => pin.section === "file_exports");
  const inputPins = pins.filter(pin => pin.direction === "input" && pin.section !== "file_exports");
  const outputPins = pins.filter(pin => pin.direction === "output");
  const editableOutputs = editor.readOnly
    ? undefined
    : getEditableOutputs({ id, type, data, position: { x: 0, y: 0 } } as ManifestNode);
  // Node-authored outputs end with an inline Add output row in the output column.
  const outputCells: (BlueprintPin | "add-output")[] = editableOutputs ? [...outputPins, "add-output"] : outputPins;
  const pinRows = Array.from(
    { length: Math.max(inputPins.length, outputCells.length) },
    (_, index) => ({ input: inputPins[index], output: outputCells[index] })
  );
  const pinSignature = pins.map(pin => dataPinId(pin.field, pin.key)).join("|");
  const branchRoutes = type === "branch" && "routes" in data && Array.isArray(data.routes)
    ? data.routes
    : [];
  const routeSignature = branchRoutes.map(route => `${route.id}:${route.label}`).join("|");
  const editingOutputKey = editableOutputs && editor.outputEditor?.nodeId === id
    ? editor.outputEditor.key
    : undefined;
  const editOutput = (pin: BlueprintPin) => editableOutputs && pin.field === editableOutputs.field
    ? () => editor.setOutputEditor({ nodeId: id, key: pin.key })
    : undefined;
  useEffect(() => { updateNodeInternals(id); }, [id, pinSignature, routeSignature, editingOutputKey, updateNodeInternals]);
  useEffect(() => () => {
    if (pendingTitleInspectRef.current !== null) window.clearTimeout(pendingTitleInspectRef.current);
  }, []);
  const cancelPendingTitleInspect = () => {
    if (pendingTitleInspectRef.current === null) return;
    window.clearTimeout(pendingTitleInspectRef.current);
    pendingTitleInspectRef.current = null;
  };
  const ring = data.connectionDropTarget ? "ring-4 ring-indigo-200" : selected || data.inspectorSelected ? theme.ring : "border-slate-300";
  return <div role="group" aria-label={`${data.label} node`} title={theme.description} className={`w-fit min-w-[180px] rounded-lg border bg-white/75 shadow-sm ${ring}`}>
    <div className={`flex items-center gap-2 rounded-t-lg border-b px-3 py-2 ${theme.bg} ${theme.border}`}>
      <theme.Icon className={`h-4 w-4 shrink-0 ${theme.text}`} />
      <div className="relative min-w-0 max-w-72">
        <span data-testid="node-title" role="button" tabIndex={0}
          aria-label={`Inspect ${data.label}`} aria-keyshortcuts={editor.readOnly ? undefined : "F2"}
          title={editor.readOnly ? undefined : "Click to inspect; double-click to rename node; press F2 to rename"}
          onPointerDown={event => {
            cancelPendingTitleInspect();
            titlePointerOriginRef.current = { x: event.clientX, y: event.clientY };
            titleWasDraggedRef.current = false;
          }}
          onPointerMove={event => {
            const origin = titlePointerOriginRef.current;
            if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 4) titleWasDraggedRef.current = true;
          }}
          onClick={event => {
            event.stopPropagation();
            if (titleWasDraggedRef.current || event.detail > 1) {
              titleWasDraggedRef.current = false;
              cancelPendingTitleInspect();
              return;
            }
            pendingTitleInspectRef.current = window.setTimeout(() => {
              pendingTitleInspectRef.current = null;
              editor.inspect(id);
            }, TITLE_DOUBLE_CLICK_DELAY_MS);
          }}
          onDoubleClick={event => { event.stopPropagation(); cancelPendingTitleInspect(); if (!editor.readOnly) editor.setRenamingNode(id); }}
          onKeyDown={event => {
            event.stopPropagation();
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              cancelPendingTitleInspect();
              editor.inspect(id);
            } else if (event.key === "F2" && !editor.readOnly) {
              event.preventDefault();
              cancelPendingTitleInspect();
              editor.setRenamingNode(id);
            }
          }}
          className={`block cursor-grab select-none truncate whitespace-nowrap text-left text-sm font-semibold active:cursor-grabbing ${renaming ? "invisible" : ""}`}>{data.label}</span>
        {renaming && !editor.readOnly && <input autoFocus aria-label="Node name" defaultValue={data.label}
          className="nodrag nopan absolute inset-0 h-full w-full rounded-sm border-0 bg-white p-0 text-sm font-semibold outline-none ring-1 ring-indigo-400"
          onFocus={event => event.currentTarget.select()}
          onClick={event => event.stopPropagation()}
          onBlur={event => { editor.rename(id, event.target.value.trim() || data.label); editor.setRenamingNode(null); }}
          onKeyDown={event => { event.stopPropagation(); if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { event.currentTarget.value = data.label; event.currentTarget.blur(); } }} />}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {status && <span className="rounded bg-indigo-50 px-1 text-xs text-indigo-700">{status}</span>}
        <button type="button" aria-label={`Actions for ${data.label}`} title="Node actions"
          aria-haspopup="menu" aria-expanded={editor.menuNodeId === id}
          className="nodrag nopan flex h-5 w-5 items-center justify-center rounded text-slate-500 hover:bg-black/5 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          onPointerDown={event => { event.stopPropagation(); cancelPendingTitleInspect(); }}
          onDoubleClick={event => event.stopPropagation()}
          onKeyDown={event => event.stopPropagation()}
          onClick={event => {
            event.stopPropagation();
            cancelPendingTitleInspect();
            const bounds = event.currentTarget.getBoundingClientRect();
            editor.openNodeMenu(id, { x: bounds.left, y: bounds.bottom + 4 });
          }}>
          <Ellipsis aria-hidden="true" className="h-4 w-4" />
        </button>
      </div>
    </div>
    {type !== "branch" && type !== "split_object" && type !== "pack_object" && type !== "constant_value" && type !== "build_array" && type !== "file_export" && <div className={`relative flex h-8 justify-between py-2 text-[10px] font-medium text-slate-500 ${type === "trigger" ? "pl-3" : "pl-8"} ${type === "response" ? "pr-3" : "pr-8"}`}>
      {type !== "trigger" ? <><ExecutionPin id={id} direction="input" isConnectable={isConnectable} /><span>▸ In</span></> : <span>Start</span>}
      {type !== "response" ? <><span>Out ▸</span><ExecutionPin id={id} direction="output" isConnectable={isConnectable} /></> : <span>Finish</span>}
    </div>}
    {type === "branch" && <div className="text-[11px] font-medium text-slate-600">
      {branchRoutes.map((route, index) => <div key={route.id} className="relative flex min-h-8 items-center justify-between gap-5 px-8 py-1">
        {index === 0
          ? <><ExecutionPin id={id} direction="input" isConnectable={isConnectable} label="Path Selector execution input" /><span className="text-[10px] text-slate-500">▸ In</span></>
          : <span aria-hidden="true" />}
        <span className="max-w-44 truncate text-right" title={route.label}>{route.label} ▸</span>
        <ExecutionPin id={id} direction="output" isConnectable={isConnectable}
          handleId={branchRouteHandle(route.id)} label={`Route ${route.label}`} />
      </div>)}
    </div>}
    {type === "constant_value" && <div className="grid grid-cols-[minmax(0,1fr)_max-content] items-center justify-between gap-x-10 border-t border-slate-100 py-1">
      <span className="min-w-0 truncate px-3 py-1 text-xs text-slate-500" title={JSON.stringify(data.value)}>{JSON.stringify(data.value)}</span>
      {outputPins[0] ? <PinRow id={id} pin={outputPins[0]} /> : <span aria-hidden="true" />}
    </div>}
    {type !== "constant_value" && !!pinRows.length && <div className="grid grid-cols-[max-content_max-content] justify-between gap-x-10 border-t border-slate-100 py-1">
      {type === "response" && <h4 className="col-span-2 px-3 py-1 text-[10px] font-semibold text-slate-500">Response Payload</h4>}
      {pinRows.map((row, index) => <div key={index} className="contents">
        {row.input ? <PinRow id={id} pin={row.input} /> : <span aria-hidden="true" />}
        {row.output === "add-output"
          ? <AddOutputRow id={id} />
          : row.output
            ? <PinRow key={row.output.key} id={id} pin={row.output} onEdit={editOutput(row.output)}
              editingType={editableOutputs && row.output.key === editingOutputKey ? schemaTypeLabel(editableOutputs.schema[row.output.key]) : undefined} />
            : <span aria-hidden="true" />}
      </div>)}
    </div>}
    {!!fileExportPins.length && <div role="group" aria-label="File exports" className="border-t border-slate-100 py-1">
      <h4 className="px-3 py-1 text-[10px] font-semibold text-slate-500">File Exports</h4>
      {fileExportPins.map(pin => <PinRow key={pin.key} id={id} pin={pin} />)}
    </div>}
  </div>;
}

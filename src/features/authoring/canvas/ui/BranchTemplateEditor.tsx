import { useLayoutEffect, useRef } from "react";
import {
  parseBranchTemplate,
  type BranchInputDefinition,
  type BranchTemplateSegment,
} from "@/src/features/authoring";
import { dataTypeColor } from "../data-connections";

const INPUT_ID_ATTRIBUTE = "data-branch-input-id";

const appendText = (segments: BranchTemplateSegment[], value: string) => {
  if (!value) return;
  const previous = segments.at(-1);
  if (previous?.type === "text") previous.value += value;
  else segments.push({ type: "text", value });
};

const editorSegments = (editor: HTMLElement): BranchTemplateSegment[] => {
  const segments: BranchTemplateSegment[] = [];
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      appendText(segments, node.textContent ?? "");
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    const inputId = node.getAttribute(INPUT_ID_ATTRIBUTE);
    if (inputId) {
      segments.push({ type: "input", inputId });
      return;
    }
    if (node.tagName === "BR") {
      appendText(segments, "\n");
      return;
    }
    const block = node.tagName === "DIV" || node.tagName === "P";
    if (block && segments.length > 0) appendText(segments, "\n");
    node.childNodes.forEach(visit);
  };
  editor.childNodes.forEach(visit);
  return segments;
};

const sameSegments = (
  left: BranchTemplateSegment[],
  right: BranchTemplateSegment[]
) => {
  const normalize = (segments: BranchTemplateSegment[]) =>
    segments.reduce<BranchTemplateSegment[]>((result, segment) => {
      if (segment.type === "text") appendText(result, segment.value);
      else result.push(segment);
      return result;
    }, []);
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
};

type MissingInputLabel = (inputId: string) => string;
const defaultMissingLabel: MissingInputLabel = () => "Missing input";

const inputPill = (
  input: BranchInputDefinition | undefined,
  inputId: string,
  missingLabel: MissingInputLabel = defaultMissingLabel
) => {
  const pill = document.createElement("span");
  const color = input ? dataTypeColor(input.type) : "#dc2626";
  pill.setAttribute(INPUT_ID_ATTRIBUTE, inputId);
  pill.setAttribute("contenteditable", "false");
  pill.className = "mx-0.5 inline-flex select-none items-center rounded-full border px-1.5 py-0.5 align-baseline text-xs font-semibold leading-none";
  pill.style.borderColor = `${color}66`;
  pill.style.backgroundColor = `${color}14`;
  pill.style.color = color;
  pill.textContent = input?.name || missingLabel(inputId);
  pill.title = input ? `${input.name} (${input.type})` : missingLabel === defaultMissingLabel ? "Missing Path Selector input" : missingLabel(inputId);
  return pill;
};

const renderSegments = (
  editor: HTMLElement,
  segments: BranchTemplateSegment[],
  inputs: BranchInputDefinition[],
  missingLabel?: MissingInputLabel
) => {
  const inputsById = new Map(inputs.map(input => [input.id, input]));
  const fragment = document.createDocumentFragment();
  segments.forEach(segment => {
    fragment.append(segment.type === "text"
      ? document.createTextNode(segment.value)
      : inputPill(inputsById.get(segment.inputId), segment.inputId, missingLabel));
  });
  editor.replaceChildren(fragment);
};

const refreshPills = (editor: HTMLElement, inputs: BranchInputDefinition[], missingLabel?: MissingInputLabel) => {
  const inputsById = new Map(inputs.map(input => [input.id, input]));
  editor.querySelectorAll<HTMLElement>(`[${INPUT_ID_ATTRIBUTE}]`).forEach(pill => {
    const inputId = pill.getAttribute(INPUT_ID_ATTRIBUTE)!;
    const replacement = inputPill(inputsById.get(inputId), inputId, missingLabel);
    if (
      pill.textContent !== replacement.textContent ||
      pill.title !== replacement.title ||
      pill.style.color !== replacement.style.color
    ) pill.replaceWith(replacement);
  });
};

const rangeInside = (editor: HTMLElement, range: Range | undefined) =>
  Boolean(range && editor.contains(range.commonAncestorContainer));

const selectedRange = (editor: HTMLElement) => {
  const selection = window.getSelection();
  if (!selection?.rangeCount) return undefined;
  const range = selection.getRangeAt(0);
  return rangeInside(editor, range) ? range : undefined;
};

const placeCaret = (range: Range) => {
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
};

const insertAtSelection = (
  editor: HTMLElement,
  node: Node,
  fallbackRange?: Range
) => {
  const range = selectedRange(editor) ??
    (rangeInside(editor, fallbackRange) ? fallbackRange : undefined) ??
    document.createRange();
  if (!rangeInside(editor, range)) {
    range.selectNodeContents(editor);
    range.collapse(false);
  }
  range.deleteContents();
  range.insertNode(node);
  const caretAnchor = document.createTextNode("");
  node.parentNode?.insertBefore(caretAnchor, node.nextSibling);
  range.setStart(caretAnchor, 0);
  range.collapse(true);
  placeCaret(range);
};

export function BranchTemplateEditor({
  label,
  value,
  inputs,
  placeholder,
  readOnly,
  missingInputLabel,
  onChange,
}: {
  label: string;
  value: BranchTemplateSegment[] | undefined;
  inputs: BranchInputDefinition[];
  placeholder?: string;
  readOnly: boolean;
  /** Pill text for references to inputs that no longer exist. */
  missingInputLabel?: MissingInputLabel;
  onChange: (value: BranchTemplateSegment[]) => void;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const savedRangeRef = useRef<Range | undefined>(undefined);
  const empty = !(value ?? []).some(segment =>
    segment.type === "input" || segment.value.length > 0
  );

  const saveSelection = () => {
    const editor = editorRef.current;
    if (!editor) return;
    const range = selectedRange(editor);
    if (range) savedRangeRef.current = range.cloneRange();
  };
  const emitChange = () => {
    const editor = editorRef.current;
    if (!editor) return;
    const segments = editorSegments(editor);
    saveSelection();
    onChange(segments);
  };

  useLayoutEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const segments = value ?? [];
    if (!sameSegments(editorSegments(editor), segments)) {
      renderSegments(editor, segments, inputs, missingInputLabel);
    } else {
      refreshPills(editor, inputs, missingInputLabel);
    }
  }, [inputs, missingInputLabel, value]);

  const insertInput = (input: BranchInputDefinition) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    insertAtSelection(
      editor,
      inputPill(input, input.id),
      savedRangeRef.current
    );
    emitChange();
  };

  const insertText = (text: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    insertAtSelection(editor, document.createTextNode(text), savedRangeRef.current);
    emitChange();
  };

  return <div className="space-y-1.5">
    <label className="app-label text-slate-500">{label}</label>
    <div className="relative">
      {empty && placeholder && <span className="pointer-events-none absolute left-2 top-2 text-sm text-slate-400">
        {placeholder}
      </span>}
      <div
        ref={editorRef}
        role="textbox"
        aria-label={label}
        aria-multiline="true"
        aria-readonly={readOnly}
        contentEditable={!readOnly}
        suppressContentEditableWarning
        onInput={emitChange}
        onKeyUp={saveSelection}
        onMouseUp={saveSelection}
        onKeyDown={event => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          insertText("\n");
        }}
        onPaste={event => {
          event.preventDefault();
          insertText(event.clipboardData.getData("text/plain"));
        }}
        onBlur={() => {
          saveSelection();
          const editor = editorRef.current;
          if (!editor) return;
          const current = editorSegments(editor);
          const parsed = current.flatMap(segment =>
            segment.type === "text"
              ? parseBranchTemplate(segment.value, inputs)
              : [segment]
          );
          if (!sameSegments(current, parsed)) onChange(parsed);
        }}
        className={`min-h-20 w-full whitespace-pre-wrap break-words rounded border p-2 text-sm leading-relaxed outline-none ${readOnly
          ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-500"
          : "border-slate-300 bg-white text-slate-900 focus:border-slate-500"}`}
      />
    </div>
    {inputs.length > 0 && <div className="flex flex-wrap items-center gap-1.5" aria-label={`Insert input into ${label}`}>
      <span className="text-[11px] text-slate-500">Insert:</span>
      {inputs.map(input => {
        const color = dataTypeColor(input.type);
        return <button
          key={input.id}
          type="button"
          disabled={readOnly}
          onMouseDown={event => event.preventDefault()}
          onClick={() => insertInput(input)}
          className="rounded-full border px-2 py-0.5 text-[11px] font-medium disabled:opacity-50"
          style={{
            borderColor: `${color}66`,
            backgroundColor: `${color}14`,
            color,
          }}
        >
          {input.name}
        </button>;
      })}
    </div>}
  </div>;
}

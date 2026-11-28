import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";

export interface NodeContextAction {
  id: string;
  label: string;
  icon: LucideIcon;
  shortcut?: string;
  disabled?: boolean;
  description?: string;
  separator?: boolean;
  destructive?: boolean;
  run: () => void;
}

export function NodeContextMenu({ actions, x, y, onClose, label = "Node actions" }: {
  actions: NodeContextAction[];
  x: number;
  y: number;
  onClose: (restoreFocus?: boolean) => void;
  label?: string;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [activeActionId, setActiveActionId] = useState<string | null>(null);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    const container = menu?.offsetParent;
    if (!menu || !(container instanceof HTMLElement)) return;
    const positionMenu = () => {
      menu.style.left = `${Math.max(8, Math.min(x, container.clientWidth - menu.offsetWidth - 8))}px`;
      menu.style.top = `${Math.max(8, Math.min(y, container.clientHeight - menu.offsetHeight - 8))}px`;
    };
    positionMenu();
    const observer = new ResizeObserver(positionMenu);
    observer.observe(container);
    observer.observe(menu);
    menu.focus();
    return () => observer.disconnect();
  }, [x, y]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) onClose(false);
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [onClose]);

  return (
    <div ref={menuRef} role="menu" aria-label={label} tabIndex={-1}
      className="nodrag nopan absolute z-50 w-64 max-w-[calc(100%_-_16px)] overflow-auto rounded-xl border border-slate-300 bg-white p-1.5 shadow-xl outline-none"
      style={{ left: x, top: y, maxHeight: "calc(100% - 16px)" }}
      onPointerDown={event => event.stopPropagation()}
      onPointerMove={event => {
        const item = (event.target as HTMLElement).closest<HTMLButtonElement>('button[role="menuitem"]');
        const enabledItem = item && !item.disabled ? item : null;
        setActiveActionId(enabledItem?.dataset.actionId ?? null);
        (enabledItem ?? menuRef.current)?.focus();
      }}
      onPointerLeave={() => {
        setActiveActionId(null);
        menuRef.current?.focus();
      }}
      onClick={event => event.stopPropagation()}
      onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }}
      onKeyDown={event => {
        event.stopPropagation();
        const modifier = event.metaKey || event.ctrlKey;
        const actionId = modifier && event.key.toLowerCase() === "c" ? "copy"
          : modifier && event.key.toLowerCase() === "d" ? "duplicate"
          : event.key === "Delete" || event.key === "Backspace" ? "delete"
          : event.key === "F2" ? "rename" : undefined;
        if (actionId) {
          event.preventDefault();
          const action = actions.find(item => item.id === actionId);
          if (action && !action.disabled) { onClose(); action.run(); }
        }
        if (event.key === "Escape" || event.key === "Tab") {
          event.preventDefault();
          onClose();
        }
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
          event.preventDefault();
          const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
          const index = items.indexOf(document.activeElement as HTMLButtonElement);
          const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
            : index === -1 ? (event.key === "ArrowDown" ? 0 : items.length - 1)
            : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
          setActiveActionId(items[next]?.dataset.actionId ?? null);
          items[next]?.focus();
        }
      }}>
      {actions.map(action => (
        <Fragment key={action.id}>
          {action.separator && <div role="separator" className="my-1 border-t border-slate-200" />}
          <button type="button" role="menuitem" tabIndex={-1} aria-label={action.label} data-action-id={action.id}
            disabled={action.disabled} title={action.description}
            onClick={() => { onClose(); action.run(); }}
            className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm outline-none disabled:opacity-40 ${action.destructive
              ? `text-red-600 ${activeActionId === action.id ? "bg-red-50" : ""}`
              : `text-slate-700 ${activeActionId === action.id ? "bg-indigo-50" : ""}`}`}>
            <action.icon aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span className="flex-1">{action.label}</span>
            {action.shortcut && <kbd aria-hidden="true" className="text-xs text-slate-500">{action.shortcut}</kbd>}
          </button>
        </Fragment>
      ))}
    </div>
  );
}

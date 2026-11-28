import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";

export interface CanvasAction {
  id: string;
  label: string;
  description?: string;
  category: string;
  icon: LucideIcon;
  shortcut?: string;
  disabled?: boolean;
  run: () => void;
}

export function CanvasActionMenu({ actions, x, y, horizontalAnchor = "left", onClose }: {
  actions: CanvasAction[];
  x: number;
  y: number;
  horizontalAnchor?: "left" | "right";
  onClose: (outsidePointerEvent?: PointerEvent) => void;
}) {
  const [search, setSearch] = useState("");
  const [activeActionId, setActiveActionId] = useState<string | null>(null);
  const [alignBottomToAnchor, setAlignBottomToAnchor] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const filtered = actions.filter(action => `${action.label} ${action.category}`.toLowerCase().includes(search.toLowerCase()));
  const activeAction = filtered.find(action => action.id === activeActionId && !action.disabled)
    ?? filtered.find(action => !action.disabled);
  const sections = Array.from(
    filtered.reduce((grouped, action) => {
      const section = grouped.get(action.category) ?? [];
      section.push(action);
      grouped.set(action.category, section);
      return grouped;
    }, new Map<string, CanvasAction[]>())
  );
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      onClose(event);
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [onClose]);
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const container = menu?.offsetParent;
    if (!menu || !(container instanceof HTMLElement)) return;
    setAlignBottomToAnchor(y + menu.offsetHeight > container.clientHeight);
  }, [actions.length, y]);

  const transforms = [
    horizontalAnchor === "right" ? "translateX(-100%)" : "",
    alignBottomToAnchor ? "translateY(-100%)" : "",
  ].filter(Boolean).join(" ");

  return (
    <div ref={menuRef} role="dialog" aria-label="Graph actions" className="nodrag nopan absolute z-50 w-72 rounded-xl border border-slate-300 bg-white p-2 shadow-xl"
      data-horizontal-anchor={horizontalAnchor}
      data-vertical-anchor={alignBottomToAnchor ? "bottom" : "top"}
      style={{ left: x, top: y, maxHeight: "min(420px, 80%)", transform: transforms || undefined }}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      onKeyDown={event => {
        if (event.key === "Escape") { event.stopPropagation(); onClose(); }
        if (event.key === "Enter") {
          event.preventDefault();
          activeAction?.run();
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("input, button:not(:disabled)"));
          const index = items.indexOf(document.activeElement as HTMLElement);
          items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
        }
      }}>
      <input autoFocus aria-label="Search graph actions" placeholder="Search nodes..." value={search}
        onFocus={() => setActiveActionId(null)}
        onChange={event => {
          setSearch(event.target.value);
          setActiveActionId(null);
        }} className="w-full rounded border border-slate-300 p-2 text-sm" />
      <div className="mt-2 max-h-[284px] overflow-auto">
        {sections.map(([category, sectionActions]) => (
          <section key={category} aria-labelledby={`graph-action-section-${category.toLowerCase().replaceAll(" ", "-")}`}
            className="mt-2 first:mt-0">
            <h2 id={`graph-action-section-${category.toLowerCase().replaceAll(" ", "-")}`}
              className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              {category}
            </h2>
            {sectionActions.map(action => {
              const Icon = action.icon;
              return <button key={action.id} title={action.description} type="button" disabled={action.disabled} onClick={action.run}
                onPointerEnter={() => { if (!action.disabled) setActiveActionId(action.id); }}
                onFocus={() => setActiveActionId(action.id)}
                className={`flex w-full items-center gap-2 py-2 pl-3.5 pr-2 text-left text-sm disabled:opacity-40 ${(search || activeActionId) && action === activeAction ? "bg-indigo-50" : ""}`}>
                <Icon data-testid="graph-action-icon" aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500" />
                <span className="min-w-0 flex-1 truncate">{action.label}</span>
                {action.shortcut && <kbd className="text-xs text-slate-500">{action.shortcut}</kbd>}
              </button>;
            })}
          </section>
        ))}
        {!filtered.length && <p role="status" className="p-3 text-sm text-slate-500">No matching actions.</p>}
      </div>
    </div>
  );
}

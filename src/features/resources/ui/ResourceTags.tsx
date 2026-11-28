"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { normalizeTags } from "../tags";

export function TagBadges({ tags }: { tags?: string[] }) {
  if (!tags?.length) return null;
  return <ul aria-label="Tags" className="m-0 mt-1.5 flex list-none flex-wrap gap-1 p-0">
    {tags.map(tag => <li key={tag} className="inline-flex h-[18px] items-center rounded-[5px] border border-slate-200 bg-slate-50 px-1.5 text-pane-caption font-medium text-slate-600">{tag}</li>)}
  </ul>;
}

/** Compact chip input for tags on a resource's settings page. */
export function TagEditor({ tags = [], onChange }: { tags?: string[]; onChange: (tags: string[]) => void }) {
  const id = useId();
  const [input, setInput] = useState("");
  const add = () => { onChange(normalizeTags([...tags, ...input.split(",")])); setInput(""); };
  const remove = (tag: string) => onChange(tags.filter(value => value !== tag));
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => { if (event.key === "Enter") { event.preventDefault(); add(); } };

  return <div className="min-w-0">
    <label htmlFor={id} className="mb-[5px] block text-pane-meta font-semibold text-slate-700">Tags</label>
    <div className="flex min-h-[34px] flex-wrap items-center gap-1.5 rounded-[7px] border border-slate-300 bg-white py-[5px] pl-1.5 pr-1 transition-[border-color,box-shadow] hover:border-slate-400 focus-within:border-slate-500 focus-within:ring-3 focus-within:ring-slate-200">
      {tags.length > 0 && <ul aria-label="Resource tags" className="flex min-w-0 max-w-full flex-wrap gap-1.5">
        {tags.map(tag => <li key={tag} className="inline-flex h-[22px] max-w-full items-center gap-0.5 rounded-[5px] border border-slate-200 bg-slate-50 pl-1.5 pr-0.5 text-pane-meta font-medium text-slate-700">
          <span className="truncate">{tag}</span>
          <button type="button" aria-label={`Remove tag ${tag}`} onClick={() => remove(tag)}
            className="grid h-4 w-4 shrink-0 place-items-center rounded-[3px] text-slate-400 hover:bg-slate-200 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--entity-500)]">
            <X aria-hidden="true" className="h-3 w-3" />
          </button>
        </li>)}
      </ul>}
      <input id={id} value={input} placeholder={tags.length ? "Add tag…" : "e.g. research, support"}
        onChange={event => setInput(event.target.value)} onKeyDown={onKeyDown}
        className="h-[22px] min-w-[120px] flex-1 bg-transparent px-1 text-pane-body text-slate-900 outline-none placeholder:text-slate-400" />
      <button type="button" disabled={!input.trim()} onClick={add}
        className="h-[22px] shrink-0 rounded-[5px] px-2 text-pane-meta font-semibold text-[var(--entity-700)] hover:bg-[var(--entity-50)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--entity-500)] disabled:cursor-default disabled:text-slate-400 disabled:hover:bg-transparent">
        Add tag
      </button>
    </div>
  </div>;
}

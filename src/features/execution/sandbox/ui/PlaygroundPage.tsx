"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Bot, ChevronRight, FlaskConical, Network, RotateCcw, Search } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { buildProjectHref, ProjectRequiredPanel, useProject } from "@/src/features/platform";
import {
  CATALOG_TOOLBAR_CLASS, CATALOG_TOOLBAR_FIELD_CLASS, CatalogEmpty, CatalogEmptyDescription, CatalogError, CatalogLoading, CatalogStatusChip,
  ResourceCatalogFrame, ResourceCatalogList, ResourceCatalogRow, WORKSTATION_GHOST_SMALL_BUTTON_CLASS, WORKSTATION_SMALL_BUTTON_CLASS, WorkspaceFrame,
  WORKSPACE_ENTITY_THEME,
} from "@/src/features/resources/ui";
import type { AgentRelease, ReleaseMetadata, SkillRelease, AgentConfig, SkillConfig } from "@/src/features/authoring";
import type { MCPServerConfig } from "@/src/features/capabilities";
import type { ReleaseTestTarget } from "../release-target";
import type { Message } from "../../types";
import { getPlaygroundDraft, type PlaygroundResource } from "../draft-transfer";
import { AgentPlayground } from "./AgentPlayground";
import { SkillPlayground } from "./SkillPlayground";
import { PlaygroundHeader } from "./PlaygroundChrome";

type ResourceChoice = { id: string; name: string; description: string; tags: string[]; kind: "skill" | "agent" };
type LoadedTarget = { identity: string; resource: PlaygroundResource; releaseTarget?: ReleaseTestTarget; version?: number };

const KIND_ICON = { skill: <Network />, agent: <Bot /> };
const KIND_CHIP = {
  skill: { label: "Skill", className: "border-violet-200 bg-violet-50 text-violet-700" },
  agent: { label: "Agent", className: "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700" },
};
const VERSION_SELECT_CLASS = "h-[26px] max-w-56 truncate rounded-md border border-slate-200 bg-slate-50 pl-2 text-pane-meta font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500";

const PlaygroundShell = ({ children }: { children: ReactNode }) => <WorkspaceFrame theme="playground">{children}</WorkspaceFrame>;

function PlaygroundSession({ target, onReturn, returnLabel, headerLeading }: { target: LoadedTarget; onReturn: () => void; returnLabel: string; headerLeading: ReactNode }) {
  const [messages, setMessages] = useState<Message[]>([]);
  return target.resource.kind === "skill"
    ? <SkillPlayground isOpen config={target.resource.config} messages={messages} setMessages={setMessages} onClose={onReturn}
        returnLabel={returnLabel} headerLeading={headerLeading} releaseTarget={target.releaseTarget} />
    : <AgentPlayground config={target.resource.config} apiEndpoint="/api/agents/simulate" showRunModeToggle onClose={onReturn}
        returnLabel={returnLabel} headerLeading={headerLeading} releaseTarget={target.releaseTarget} />;
}

function ProjectPlayground({ projectId }: { projectId: string }) {
  const router = useRouter();
  const search = useSearchParams();
  const kind = search.get("kind") === "agent" ? "agent" : "skill";
  const id = search.get("id") || "";
  const token = search.get("draft") || "";
  const releaseId = search.get("release") || "";
  const fromEditor = search.has("editor") || Boolean(token);
  const editorId = search.get("editor") || id;
  const identity = `${kind}:${id}:${token}:${releaseId}`;
  const [query, setQuery] = useState(search.get("q") || "");
  const [type, setType] = useState(search.get("type") || "all");
  const [reload, setReload] = useState(0);
  const [choices, setChoices] = useState<ResourceChoice[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [releases, setReleases] = useState<ReleaseMetadata[]>([]);
  const [versionsError, setVersionsError] = useState("");
  const [loaded, setLoaded] = useState<LoadedTarget | null>(null);
  const [failure, setFailure] = useState<{ identity: string; message: string } | null>(null);
  const filterId = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const listScrollTop = useRef(0);
  const target = loaded?.identity === identity ? loaded : null;
  const error = failure?.identity === identity ? failure.message : "";

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setCatalogLoading(true); setCatalogError("");
      try {
        const [skillsResponse, agentsResponse] = await Promise.all([
          fetch(`/api/skills?projectId=${projectId}`, { signal: controller.signal, cache: "no-store" }),
          fetch(`/api/agents?projectId=${projectId}`, { signal: controller.signal, cache: "no-store" }),
        ]);
        if (!skillsResponse.ok || !agentsResponse.ok) throw new Error("Could not load this project's Skills and Agents.");
        const skills: { skills: SkillConfig[] } = await skillsResponse.json();
        const agents: { agents: AgentConfig[] } = await agentsResponse.json();
        if (controller.signal.aborted) return;
        setChoices([
          ...skills.skills.map(skill => ({ id: skill.id, name: skill.name, description: skill.description || "", tags: skill.tags ?? [], kind: "skill" as const })),
          ...agents.agents.map(agent => ({ id: agent.id, name: agent.name, description: agent.description || "", tags: agent.tags ?? [], kind: "agent" as const })),
        ].sort((left, right) => left.name.localeCompare(right.name) || left.kind.localeCompare(right.kind) || left.id.localeCompare(right.id)));
      } catch (problem) {
        if (!controller.signal.aborted) setCatalogError(problem instanceof Error ? problem.message : "Could not load Playground resources.");
      } finally { if (!controller.signal.aborted) setCatalogLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [projectId, reload]);

  useEffect(() => {
    if (!id || editorId === "new") return;
    const controller = new AbortController();
    setVersionsError(""); setReleases([]);
    void fetch(`/api/projects/${projectId}/${kind === "skill" ? "skills" : "agents"}/${id}/releases`, { signal: controller.signal, cache: "no-store" })
      .then(async response => { if (!response.ok) throw new Error("Could not load released versions."); return response.json(); })
      .then(data => { if (!controller.signal.aborted) setReleases(data.releases); })
      .catch(problem => { if (!controller.signal.aborted) setVersionsError(problem instanceof Error ? problem.message : "Could not load released versions."); });
    return () => controller.abort();
  }, [id, kind, projectId, editorId, reload]);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    async function load() {
      setLoaded(null); setFailure(null);
      try {
        if (releaseId) {
          if (token) throw new Error("Choose either an editor draft or a released version.");
          const base = `/api/projects/${projectId}/${kind === "skill" ? "skills" : "agents"}/${id}/releases/${releaseId}`;
          const response = await fetch(base, { signal: controller.signal, cache: "no-store" });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error?.message || "This release is unavailable in the current project.");
          let connections: MCPServerConfig[];
          let resource: PlaygroundResource;
          if (kind === "skill") {
            const release: SkillRelease = data.release;
            resource = { kind, config: release.source_json };
            connections = Object.values(release.execution_manifest_json.connection_definitions).map(server => ({ ...server, health_url: server.health_url ?? undefined, status: "Active" }));
          } else {
            const release: AgentRelease = data.release;
            resource = { kind, config: release.snapshot_json.source };
            const pinned: SkillRelease[] = await Promise.all(release.snapshot_json.skill_bindings.map(async binding => {
              const child = await fetch(`/api/projects/${projectId}/skills/${binding.skill_id}/releases/${binding.skill_release_id}`, { signal: controller.signal, cache: "no-store" });
              if (!child.ok) throw new Error("A pinned Skill release is unavailable.");
              return (await child.json()).release;
            }));
            const definitions = pinned.flatMap(skill => Object.values(skill.execution_manifest_json.connection_definitions));
            connections = definitions.map(server => ({ ...server, health_url: server.health_url ?? undefined, status: "Active" as const }));
          }
          if (!controller.signal.aborted) setLoaded({ identity, resource, releaseTarget: { endpoint: `${base}/run`, connections }, version: data.release.version });
          return;
        }
        if (token) {
          const draft = getPlaygroundDraft(token, projectId);
          if (!draft || draft.kind !== kind || draft.config.id !== id) throw new Error("The editor draft is no longer available in this tab. Return to the editor and choose Test again; its local draft is preserved.");
          setLoaded({ identity, resource: draft });
          return;
        }
        const response = await fetch(`/api/${kind === "skill" ? "skills" : "agents"}/${id}?projectId=${projectId}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("This resource is unavailable in the current project. Choose another resource or retry.");
        const data = await response.json();
        if (!controller.signal.aborted) setLoaded({ identity, resource: kind === "skill" ? { kind, config: data.skill } : { kind, config: data.agent } });
      } catch (problem) {
        if (!controller.signal.aborted) setFailure({ identity, message: problem instanceof Error ? problem.message : "Could not load Playground." });
      }
    }
    void load();
    return () => controller.abort();
  }, [id, identity, kind, projectId, reload, token, releaseId]);

  useEffect(() => { if (!id && listRef.current) listRef.current.scrollTop = listScrollTop.current; }, [id, catalogLoading]);

  const listQuery = () => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("q", query);
    if (type !== "all") params.set("type", type);
    return params;
  };
  const listHref = () => {
    const params = listQuery().toString();
    return `${buildProjectHref(projectId, "playground")}${params ? `?${params}` : ""}`;
  };
  const goToList = () => router.push(listHref());
  const onReturn = () => {
    if (!fromEditor) { goToList(); return; }
    const editor = buildProjectHref(projectId, kind === "skill" ? "skills" : "agents", editorId || undefined);
    router.push(releaseId ? `${editor}?${new URLSearchParams({ view: "releases", release: releaseId })}` : editor);
  };
  const returnLabel = fromEditor ? "Return to editor" : "Back to resources";
  const testLabel = target?.version !== undefined ? `Testing released v${target.version}` : token ? "Testing editor draft" : "Testing saved configuration";
  const controls = <>
    <span aria-hidden="true" style={WORKSPACE_ENTITY_THEME[kind].style} className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-[7px] border border-[var(--entity-100)] bg-[var(--entity-50)] text-[var(--entity-600)] max-sm:hidden [&_svg]:h-[15px] [&_svg]:w-[15px]">
      {KIND_ICON[kind]}
    </span>
    <h1 className={`shrink-0 text-pane-section ${target ? "font-medium text-slate-500" : "font-[650] text-slate-900"}`}>Playground</h1>
    {target && <span className="flex min-w-0 items-center gap-1 text-pane-section">
      <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-slate-300" />
      <span className="max-w-52 truncate font-[650] text-slate-900" title={target.resource.config.name}>{target.resource.config.name}</span>
    </span>}
    <select aria-label="Version to test" className={VERSION_SELECT_CLASS} value={releaseId || (token ? "draft" : "working")} onChange={event => {
      if (event.target.value === "draft") return;
      const params = new URLSearchParams(search.toString());
      params.delete("draft"); params.delete("release");
      if (event.target.value !== "working") params.set("release", event.target.value);
      router.push(`${buildProjectHref(projectId, "playground")}?${params}`);
    }}>
      {token && <option value="draft">Editor draft</option>}
      <option value="working" disabled={editorId === "new"}>Saved working configuration</option>
      {releases.map(release => <option key={release.id} value={release.id}>Released v{release.version}</option>)}
    </select>
    {target && <p role="status" aria-label="Test configuration" className="sr-only">{target.resource.config.name} — {testLabel}</p>}
    {versionsError && <span role="alert" className="inline-flex items-center gap-1.5 text-pane-meta text-red-700">{versionsError}
      <button type="button" className={WORKSTATION_SMALL_BUTTON_CLASS} onClick={() => setReload(value => value + 1)}>Retry versions</button></span>}
    {!token && !releaseId && target && <button type="button" onClick={() => setReload(value => value + 1)} className={WORKSTATION_GHOST_SMALL_BUTTON_CLASS}>
      <RotateCcw aria-hidden="true" />Reload saved
    </button>}
  </>;

  if (id) return <PlaygroundShell>
    {!target && <PlaygroundHeader backLabel={returnLabel} onBack={onReturn} leading={controls} />}
    <div className="min-h-0 flex-1">
      {error ? <CatalogError message={error} alertLabel="Playground error" retryLabel="Retry Playground" onRetry={() => setReload(value => value + 1)} />
        : target ? <PlaygroundSession key={`${identity}:${JSON.stringify(target.resource)}`} target={target} onReturn={onReturn} returnLabel={returnLabel} headerLeading={controls} />
        : <CatalogLoading label="Loading Playground…" />}
    </div>
  </PlaygroundShell>;

  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const visibleChoices = choices.filter(choice => (type === "all" || choice.kind === type)
    && terms.every(term => `${choice.name} ${choice.description} ${choice.tags.join(" ")}`.toLowerCase().includes(term)));
  const isReady = !catalogLoading && !catalogError;
  const clearFilters = () => { setQuery(""); setType("all"); };
  return <ResourceCatalogFrame theme="playground" icon={<FlaskConical />} title="Playground" count={isReady ? choices.length : undefined} action={null}
    toolbar={isReady && choices.length > 0 ? <div className={CATALOG_TOOLBAR_CLASS}>
      <label htmlFor={`${filterId}-search`} className="sr-only">Search resources</label>
      <div className="relative min-w-48 max-w-sm flex-1">
        <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <input id={`${filterId}-search`} type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Search names, descriptions, or tags" className={`${CATALOG_TOOLBAR_FIELD_CLASS} w-full pl-8 pr-2.5 placeholder:text-slate-400`} />
      </div>
      <label htmlFor={`${filterId}-type`} className="sr-only">Resource type</label>
      <select id={`${filterId}-type`} className={`${CATALOG_TOOLBAR_FIELD_CLASS} min-w-36 px-2`} value={type} onChange={event => setType(event.target.value)}>
        <option value="all">Skills and Agents</option><option value="skill">Skills</option><option value="agent">Agents</option>
      </select>
      {(query || type !== "all") && <button type="button" onClick={clearFilters}
        className="h-[30px] rounded-[7px] px-2.5 text-pane-meta font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--entity-500)]">
        Clear filters
      </button>}
    </div> : undefined}>
    <div ref={listRef} onScroll={event => { listScrollTop.current = event.currentTarget.scrollTop; }} className="app-scrollbar h-full overflow-y-auto" role="region" aria-label="Playground resources">
      {catalogLoading ? <CatalogLoading label="Loading Playground resources…" />
        : catalogError ? <CatalogError message={catalogError} alertLabel="Playground resources error" retryLabel="Retry resources" onRetry={() => setReload(value => value + 1)} />
        : !choices.length ? <CatalogEmpty icon={<FlaskConical />} title="Nothing to test yet">
          <CatalogEmptyDescription>Create a Skill or Agent in this project to start testing.</CatalogEmptyDescription>
        </CatalogEmpty>
        : <>
          <p role="status" className="sr-only">{visibleChoices.length} of {choices.length} resources</p>
          {visibleChoices.length ? <ResourceCatalogList label="Skills and Agents">
            {visibleChoices.map(choice => {
              const params = listQuery(); params.set("kind", choice.kind); params.set("id", choice.id);
              return <ResourceCatalogRow key={`${choice.kind}:${choice.id}`} id={`playground-${choice.kind}-${choice.id}`}
                href={`${buildProjectHref(projectId, "playground")}?${params}`} label={`Test ${choice.name}`}
                icon={KIND_ICON[choice.kind]} iconTheme={choice.kind} name={choice.name} description={choice.description || undefined} tags={choice.tags}
                status={<CatalogStatusChip className={KIND_CHIP[choice.kind].className}>{KIND_CHIP[choice.kind].label}</CatalogStatusChip>} />;
            })}
          </ResourceCatalogList> : <CatalogEmpty title="No resources match your search.">
            <button type="button" className={`${WORKSTATION_SMALL_BUTTON_CLASS} mt-1.5`} onClick={clearFilters}>Show all resources</button>
          </CatalogEmpty>}
        </>}
    </div>
  </ResourceCatalogFrame>;
}

export function PlaygroundPage() {
  const { currentProject, isLoading } = useProject();
  if (isLoading) return <PlaygroundShell><CatalogLoading label="Loading project…" /></PlaygroundShell>;
  if (!currentProject) return <PlaygroundShell><ProjectRequiredPanel tone="orange" className="m-3.5" resourceLabel="Playground resources" /></PlaygroundShell>;
  return <ProjectPlayground key={currentProject.id} projectId={currentProject.id} />;
}

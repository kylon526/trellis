"use client";

import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { useState, useRef, useEffect } from "react";
import {
  Bot,
  Network,
  Wrench,
  Server,
  BookOpen,
  HelpCircle,
  Rocket,
  Grid3X3,
  Database,
  MessageSquareText,
  Code2,
  AlertTriangle,
  Keyboard,
  Search,
  ChevronRight,
  Sparkles,
  Send,
  Loader2,
  User,
} from "lucide-react";
import ReactMarkdown, { type Components } from "react-markdown";
import {
  HELP_FAQS,
  HELP_SHORTCUTS,
  HELP_TAXONOMY,
} from "@/src/features/help/docs";
import { useProject } from "@/src/features/platform";
import { CATALOG_ICON_TILE_CLASS, CATALOG_TOOLBAR_FIELD_CLASS, WorkspaceFrame } from "@/src/features/resources/ui";

type DocSection =
  | "taxonomy"
  | "quickstart"
  | "canvas"
  | "state"
  | "prompting"
  | "api"
  | "troubleshooting"
  | "shortcuts"
  | "ai-helper";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

type MarkdownCodeProps = ComponentPropsWithoutRef<"code"> & {
  inline?: boolean;
};

const INLINE_CODE_CLASS = "rounded-[4px] border border-slate-200 bg-slate-50 px-1 py-px font-mono text-pane-meta text-slate-800";
const PRE_CLASS = "app-scrollbar overflow-x-auto rounded-[7px] border border-slate-200 bg-slate-50 px-3 py-2.5 font-mono text-pane-meta leading-relaxed text-slate-700";
const KBD_CLASS = "inline-flex h-[22px] items-center whitespace-nowrap rounded-[5px] border border-slate-200 border-b-slate-300 bg-slate-50 px-1.5 font-mono text-pane-meta text-slate-700";
const DOC_CARD_CLASS = "rounded-[10px] border border-slate-200 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgba(15,23,42,.04)]";
const DOC_CARD_TITLE_CLASS = "text-pane-section font-[650] text-slate-900";
const DOC_CARD_BODY_CLASS = "mt-1 text-pane-body leading-relaxed text-slate-600";
const DOC_GROUP_LABEL_CLASS = "mb-2 text-pane-caption font-semibold uppercase tracking-[.04em] text-slate-400";
const DOC_TABLE_HEAD_CLASS = "border-b border-slate-200 text-pane-caption font-semibold uppercase tracking-[.04em] text-slate-400";
// Mirrors the Playground composer; execution UI internals are not importable from routes.
const COMPOSER_CLASS = "flex items-center gap-2 rounded-[10px] border border-slate-300 bg-white p-1 pl-3 shadow-[0_1px_2px_rgba(15,23,42,.04)] transition-[border-color,box-shadow] focus-within:border-slate-500 focus-within:ring-3 focus-within:ring-slate-200 has-[:disabled]:bg-slate-50";
const COMPOSER_INPUT_CLASS = "h-[34px] min-w-0 flex-1 bg-transparent text-pane-body text-slate-900 outline-none placeholder:text-slate-400 disabled:cursor-not-allowed";
const SEND_BUTTON_CLASS = "grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[7px] bg-slate-900 text-white transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-slate-900 [&_svg]:h-4 [&_svg]:w-4";

const markdownComponents: Components = {
  p: (props) => (
    <p className="mb-3 text-pane-body leading-relaxed text-slate-700 last:mb-0" {...props} />
  ),
  ul: (props) => (
    <ul className="mb-3 list-disc space-y-1.5 pl-5 text-pane-body text-slate-700 last:mb-0" {...props} />
  ),
  ol: (props) => (
    <ol className="mb-3 list-decimal space-y-1.5 pl-5 text-pane-body text-slate-700 last:mb-0" {...props} />
  ),
  li: (props) => <li className="pl-1" {...props} />,
  h1: (props) => (
    <h1 className="mb-2 mt-4 text-pane-section font-[650] text-slate-900 first:mt-0" {...props} />
  ),
  h2: (props) => (
    <h2 className="mb-2 mt-4 text-pane-section font-[650] text-slate-900 first:mt-0" {...props} />
  ),
  h3: (props) => (
    <h3 className="mb-1.5 mt-3 text-pane-body font-[650] text-slate-900 first:mt-0" {...props} />
  ),
  strong: (props) => <strong className="font-semibold text-slate-900" {...props} />,
  a: (props) => (
    <a className="font-medium text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-500" {...props} />
  ),
  blockquote: (props) => (
    <blockquote className="mb-3 border-l-2 border-slate-300 pl-3 text-pane-body text-slate-600" {...props} />
  ),
  code: ({ className, children, ...props }: MarkdownCodeProps) => {
    const isInline = !className;
    return isInline ? (
      <code className={INLINE_CODE_CLASS} {...props}>
        {children}
      </code>
    ) : (
      <pre className={`${PRE_CLASS} mb-3`}>
        <code className={className} {...props}>
          {children}
        </code>
      </pre>
    );
  },
};

function DocHeader({ title, description }: { title: string; description: string }) {
  return <div>
    <h2 className="text-pane-title font-[650] text-slate-900">{title}</h2>
    <p className="mt-1 text-pane-body text-slate-600">{description}</p>
  </div>;
}

function DocCard({ title, titleClassName = "text-slate-900", children }: { title: string; titleClassName?: string; children: ReactNode }) {
  return <div className={DOC_CARD_CLASS}>
    <h3 className={`${DOC_CARD_TITLE_CLASS} ${titleClassName}`}>{title}</h3>
    <div className={DOC_CARD_BODY_CLASS}>{children}</div>
  </div>;
}

export default function HelpPage() {
  const { currentProject } = useProject();
  const [activeSection, setActiveSection] = useState<DocSection>("taxonomy");
  const [searchQuery, setSearchQuery] = useState("");

  // AI Helper State
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content:
        "Hi! I'm your Trellis documentation helper. I can answer questions about Agents, Skills, graph dataflow, live runtime APIs, and troubleshooting. How can I help?",
    },
  ]);
  const [chatInput, setChatInput] = useState("");
  const [isChatLoading, setIsChatLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const sidebarNav = [
    {
      id: "ai-helper",
      label: "Ask AI Helper",
      icon: Sparkles,
      color: "text-fuchsia-600",
    },
    {
      id: "taxonomy",
      label: "Agentic Taxonomy",
      icon: HelpCircle,
      color: "text-indigo-600",
    },
    {
      id: "quickstart",
      label: "Quick Start Guides",
      icon: Rocket,
      color: "text-fuchsia-600",
    },
    {
      id: "canvas",
      label: "Canvas & Editor Guide",
      icon: Grid3X3,
      color: "text-sky-600",
    },
    {
      id: "state",
      label: "State & Schema",
      icon: Database,
      color: "text-violet-600",
    },
    {
      id: "prompting",
      label: "Prompt Engineering",
      icon: MessageSquareText,
      color: "text-amber-600",
    },
    {
      id: "api",
      label: "API & Integration",
      icon: Code2,
      color: "text-emerald-600",
    },
    {
      id: "troubleshooting",
      label: "Troubleshooting",
      icon: AlertTriangle,
      color: "text-red-600",
    },
    {
      id: "shortcuts",
      label: "Keyboard Shortcuts",
      icon: Keyboard,
      color: "text-slate-600",
    },
  ];

  const taxonomy = HELP_TAXONOMY.map((item) => {
    switch (item.title) {
      case "Project":
        return {
          ...item,
          icon: <Database className="h-4 w-4 text-indigo-600" />,
          bg: "bg-indigo-50",
          border: "border-indigo-200",
        };
      case "Agent":
        return {
          ...item,
          icon: <Bot className="h-4 w-4 text-fuchsia-600" />,
          bg: "bg-fuchsia-50",
          border: "border-fuchsia-200",
        };
      case "Skill":
        return {
          ...item,
          icon: <Network className="h-4 w-4 text-violet-600" />,
          bg: "bg-violet-50",
          border: "border-violet-200",
        };
      case "Tool":
        return {
          ...item,
          icon: <Wrench className="h-4 w-4 text-amber-700" />,
          bg: "bg-amber-50",
          border: "border-amber-200",
        };
      default:
        return {
          ...item,
          icon: <Server className="h-4 w-4 text-emerald-700" />,
          bg: "bg-emerald-50",
          border: "border-emerald-200",
        };
    }
  });

  const faqs = HELP_FAQS;
  const shortcuts = HELP_SHORTCUTS;

  const searchTerms = searchQuery.toLowerCase().split(" ").filter(Boolean);

  const fuzzyMatch = (text: string) => {
    if (searchTerms.length === 0) return true;
    const lowerText = text.toLowerCase();
    return searchTerms.every((term) => lowerText.includes(term));
  };

  const matchedNav = sidebarNav.filter((nav) => fuzzyMatch(nav.label));
  const matchedTaxonomy = taxonomy.filter(
    (t) => fuzzyMatch(t.title) || fuzzyMatch(t.job) || fuzzyMatch(t.description)
  );
  const matchedFaqs = faqs.filter(
    (f) => fuzzyMatch(f.question) || fuzzyMatch(f.answer)
  );
  const matchedShortcuts = shortcuts.filter(
    (s) => fuzzyMatch(s.action) || fuzzyMatch(s.keys)
  );

  const isSearching = searchTerms.length > 0;
  const hasNoResults =
    matchedNav.length === 0 &&
    matchedTaxonomy.length === 0 &&
    matchedFaqs.length === 0 &&
    matchedShortcuts.length === 0;

  useEffect(() => {
    if (scrollRef.current)
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [chatMessages]);

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;

    const userMessage = chatInput.trim();
    const newMessages: ChatMessage[] = [
      ...chatMessages,
      { role: "user", content: userMessage },
    ];
    setChatMessages(newMessages);
    setChatInput("");
    setIsChatLoading(true);

    try {
      const res = await fetch("/api/help/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: newMessages, projectId: currentProject?.id }),
      });

      if (!res.body) throw new Error("No readable stream available");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      setChatMessages((prev) => [...prev, { role: "assistant", content: "" }]);

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() || "";

        for (const part of parts) {
          if (part.startsWith("data: ")) {
            const dataStr = part.slice(6);
            if (dataStr.trim() === "[DONE]") break;

            try {
              const parsed = JSON.parse(dataStr);
              if (parsed.text) {
                setChatMessages((prev) => {
                  const updated = [...prev];
                  const lastIndex = updated.length - 1;
                  updated[lastIndex] = {
                    ...updated[lastIndex],
                    content: updated[lastIndex].content + parsed.text,
                  };
                  return updated;
                });
              } else if (parsed.error) {
                console.error(parsed.error);
              }
            } catch {}
          }
        }
      }
    } catch (err: unknown) {
      console.error("Chat failed:", err);
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: "❌ I encountered an error trying to process your request.",
        },
      ]);
    } finally {
      setIsChatLoading(false);
    }
  };

  const selectSection = (section: DocSection) => {
    setActiveSection(section);
    setSearchQuery("");
  };
  const isChat = activeSection === "ai-helper" && !isSearching;

  return (
    <WorkspaceFrame theme="neutral">
      <header className="flex h-[50px] shrink-0 items-center gap-2 border-b border-slate-200 bg-white pl-3.5 pr-2.5 max-lg:pl-3">
        <span aria-hidden="true" className={`${CATALOG_ICON_TILE_CLASS} h-[26px] w-[26px] max-sm:hidden [&_svg]:h-[15px] [&_svg]:w-[15px]`}><BookOpen /></span>
        <h1 className="truncate text-pane-section font-[650] text-slate-900">Documentation</h1>
        <div className="relative ml-auto w-64 max-w-[50%]">
          <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Search documentation"
            placeholder="Search docs..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className={`${CATALOG_TOOLBAR_FIELD_CLASS} w-full pl-8 pr-2.5 placeholder:text-slate-400`}
          />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 max-md:flex-col">
        <nav aria-label="Documentation sections" className="app-scrollbar shrink-0 overflow-y-auto border-slate-200 bg-slate-50/60 p-2 max-md:max-h-48 max-md:border-b md:w-60 md:border-r">
          <ul className="m-0 grid list-none gap-0.5 p-0">
            {sidebarNav.map((nav) => {
              const isActive = activeSection === nav.id && !isSearching;
              return (
                <li key={nav.id}>
                  <button
                    type="button"
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => selectSection(nav.id as DocSection)}
                    className={`flex h-8 w-full items-center gap-2 rounded-[7px] px-2.5 text-left text-pane-body transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-slate-500 ${
                      isActive
                        ? "bg-white font-semibold text-slate-900 shadow-[0_0_0_1px_var(--color-slate-200),0_1px_2px_rgba(15,23,42,.06)]"
                        : "font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`}
                  >
                    <nav.icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${isActive ? nav.color : "text-slate-400"}`} />
                    <span className="truncate">{nav.label}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        {isChat ? (
          <section aria-labelledby="help-chat-title" className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
            <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-3.5 py-2.5">
              <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-md border border-fuchsia-100 bg-fuchsia-50 text-fuchsia-600 [&_svg]:h-3.5 [&_svg]:w-3.5"><Sparkles /></span>
              <div className="min-w-0">
                <h2 id="help-chat-title" className="text-pane-section font-[650] text-slate-900">Ask AI Helper</h2>
                <p className="text-pane-meta text-slate-500">Answers come from the same Trellis documentation shown on this page.</p>
              </div>
            </div>

            <div ref={scrollRef} className="app-scrollbar min-h-0 flex-1 overflow-y-auto">
              <div className="mx-auto grid w-full max-w-[880px] gap-4 px-6 py-5 max-sm:px-3.5">
                {chatMessages.map((msg, i) => (
                  <div key={i} className={`flex w-full gap-2.5 ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                    {msg.role === "assistant" && (
                      <span aria-hidden="true" className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[7px] border border-fuchsia-100 bg-fuchsia-50 text-fuchsia-600 [&_svg]:h-3.5 [&_svg]:w-3.5"><Sparkles /></span>
                    )}
                    <div className={`max-w-[85%] rounded-[10px] px-3.5 py-2.5 ${msg.role === "user" ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,.04)]"}`}>
                      {msg.role === "user" ? (
                        <p className="m-0 whitespace-pre-wrap text-pane-body leading-relaxed">{msg.content}</p>
                      ) : (
                        <ReactMarkdown components={markdownComponents}>{msg.content}</ReactMarkdown>
                      )}
                    </div>
                    {msg.role === "user" && (
                      <span aria-hidden="true" className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[7px] border border-slate-200 bg-slate-100 text-slate-600 [&_svg]:h-3.5 [&_svg]:w-3.5"><User /></span>
                    )}
                  </div>
                ))}
                {isChatLoading && (
                  <p role="status" className="flex items-center gap-2 pl-[38px] text-pane-meta font-medium text-slate-500">
                    <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin text-fuchsia-500" />
                    Searching documentation...
                  </p>
                )}
              </div>
            </div>

            <div className="shrink-0 border-t border-slate-200 bg-white px-3.5 py-2.5 max-sm:px-3">
              <form onSubmit={handleSendChat} className={`${COMPOSER_CLASS} mx-auto max-w-[880px]`}>
                <input
                  type="text"
                  aria-label="Ask a question about the documentation"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Ask a question about the documentation..."
                  className={COMPOSER_INPUT_CLASS}
                  disabled={isChatLoading}
                />
                <button type="submit" aria-label="Send question" disabled={isChatLoading || !chatInput.trim()} className={SEND_BUTTON_CLASS}>
                  <Send aria-hidden="true" />
                </button>
              </form>
            </div>
          </section>
        ) : (
          <main className="app-scrollbar min-h-0 min-w-0 flex-1 overflow-y-auto bg-white">
            <div className="mx-auto grid w-full max-w-[880px] gap-5 px-6 pb-12 pt-5 max-sm:px-3.5 max-sm:pb-8 max-sm:pt-3">
              {isSearching ? (
                <>
                  <DocHeader title="Search Results" description={`Showing results for "${searchQuery}"`} />

                  {hasNoResults ? (
                    <div role="status" className="flex flex-col items-center gap-1.5 rounded-[10px] border border-dashed border-slate-300 px-6 py-12 text-center">
                      <Search aria-hidden="true" className="mb-1 h-6 w-6 text-slate-300" />
                      <p className="text-pane-section font-[650] text-slate-900">No matches found.</p>
                      <p className="text-pane-meta text-slate-500">Try adjusting your search terms.</p>
                    </div>
                  ) : (
                    <>
                      {matchedNav.length > 0 && (
                        <div>
                          <h3 className={DOC_GROUP_LABEL_CLASS}>Documentation Sections</h3>
                          <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
                            {matchedNav.map((nav) => (
                              <li key={nav.id}>
                                <button
                                  type="button"
                                  onClick={() => selectSection(nav.id as DocSection)}
                                  className="group flex h-11 w-full items-center gap-2.5 rounded-[10px] border border-slate-200 bg-white px-3 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500"
                                >
                                  <nav.icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${nav.color}`} />
                                  <span className="min-w-0 flex-1 truncate text-pane-body font-[650] text-slate-900">{nav.label}</span>
                                  <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-300 transition-[color,transform] group-hover:translate-x-0.5 group-hover:text-slate-500" />
                                </button>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {matchedTaxonomy.length > 0 && (
                        <div>
                          <h3 className={DOC_GROUP_LABEL_CLASS}>Taxonomy & Concepts</h3>
                          <div className="grid gap-2">
                            {matchedTaxonomy.map((item) => (
                              <TaxonomyCard key={item.title} item={item} />
                            ))}
                          </div>
                        </div>
                      )}

                      {matchedFaqs.length > 0 && (
                        <div>
                          <h3 className={DOC_GROUP_LABEL_CLASS}>Troubleshooting (FAQs)</h3>
                          <div className="grid gap-2">
                            {matchedFaqs.map((faq, idx) => (
                              <DocCard key={idx} title={faq.question}>{faq.answer}</DocCard>
                            ))}
                          </div>
                        </div>
                      )}

                      {matchedShortcuts.length > 0 && (
                        <div>
                          <h3 className={DOC_GROUP_LABEL_CLASS}>Keyboard Shortcuts</h3>
                          <ShortcutsTable shortcuts={matchedShortcuts} />
                        </div>
                      )}
                    </>
                  )}
                </>
              ) : (
                <>
                  {activeSection === "taxonomy" && (
                    <>
                      <DocHeader title="Agentic Taxonomy" description="Understanding the building blocks of the system is crucial for effective authoring." />
                      <div className="grid gap-3 md:grid-cols-2">
                        {taxonomy.map((item) => (
                          <TaxonomyCard key={item.title} item={item} />
                        ))}
                      </div>
                    </>
                  )}

                  {activeSection === "quickstart" && (
                    <>
                      <DocHeader title="Quick Start Guides" description="Build, test and ship your first Skill and Agent." />
                      <ol className={`${DOC_CARD_CLASS} m-0 grid list-decimal gap-2 pl-9 text-pane-body leading-relaxed text-slate-700 marker:font-semibold marker:text-slate-400`}>
                        <li>Select or create an Organization and Project using the scope selector.</li>
                        <li>Create reusable Tools and connect MCP Servers from their catalogs.</li>
                        <li>Open Skills and create a Skill. Connect the Trigger to executable nodes and a Response; typed data wires carry values.</li>
                        <li>Open Agents and create an Agent. Set its instructions and choose its attached Skills.</li>
                        <li>Test the unsaved configuration in the editor playground. Inspect traces and resume interrupts there.</li>
                        <li>Save the resource, then call its direct API. Every new run resolves current saved dependencies.</li>
                      </ol>
                    </>
                  )}

                  {activeSection === "canvas" && (
                    <>
                      <DocHeader title="Canvas & Editor Guide" description="The Skill Canvas defines deterministic execution flow and how values move between node pins and execution steps." />
                      <div className="grid gap-2">
                        <DocCard title="Trigger" titleClassName="text-sky-700">
                          Starts the graph and exposes incoming payload fields on
                          typed output pins. New skills already include one
                          protected Trigger, and Trigger nodes cannot receive
                          incoming edges.
                        </DocCard>
                        <DocCard title="Tool Node" titleClassName="text-amber-700">
                          Calls a project Tool defined by a prompt template and
                          input/output schemas. Connect its typed inputs and
                          outputs to other nodes; the node can override the
                          skill-level reasoning and runtime limits.
                        </DocCard>
                        <DocCard title="MCP Action" titleClassName="text-emerald-700">
                          Calls an external action exposed by a configured MCP
                          server. Select the server tool, connect values into its
                          arguments, provide any required runtime headers, and
                          consume the <code className={INLINE_CODE_CLASS}>mcp_response</code> output pin.
                        </DocCard>
                        <DocCard title="Interrupt" titleClassName="text-orange-700">
                          Pauses execution before the node and waits for human
                          feedback. The submitted feedback is checkpointed for
                          resume and exposed through the Interrupt output pin.
                        </DocCard>
                        <DocCard title="Response" titleClassName="text-purple-700">
                          Produces the final payload from its connected input
                          pins. Responses can also export compatible run-state
                          values as PDF, CSV, TXT, or Markdown files, and Response
                          nodes cannot have outgoing edges.
                        </DocCard>
                        <DocCard title="Edges and Routing">
                          Execution input and output pins each accept one edge;
                          dragging a connected pin replaces its previous edge.
                          Path Selector nodes use connected typed inputs and ordered
                          natural-language criteria to execute only the first
                          clearly matching output. Every Path Selector has an Otherwise
                          fallback for unmatched or failed evaluations.
                        </DocCard>
                      </div>
                    </>
                  )}

                  {activeSection === "state" && (
                    <>
                      <DocHeader title="State & Schema Management" description="Typed wires define ordinary dataflow. The runtime keeps checkpointable state internally for routing and resume." />
                      <div className="grid gap-2">
                        <DocCard title="Run State">
                          Run state is internal execution storage. It retains pin
                          values across steps, supports conditional routing, and is
                          checkpointed when an Interrupt pauses a skill.
                        </DocCard>
                        <DocCard title="Typed Pin Dataflow">
                          <p>
                            Persisted data wires are the source of truth for ordinary
                            values. Each source pin compiles to a private runtime
                            channel, so unrelated outputs cannot overwrite each other:
                          </p>
                          <ul className="mt-2 grid list-disc gap-1.5 pl-5">
                            <li>
                              <strong className="font-semibold text-slate-900">Trigger outputs:</strong> expose incoming payload
                              fields.
                            </li>
                            <li>
                              <strong className="font-semibold text-slate-900">Input pins:</strong> consume a compatible source
                              output. Constants and array builders provide static data.
                            </li>
                            <li>
                              <strong className="font-semibold text-slate-900">Output pins:</strong> publish typed Tool and MCP
                              Action results for one or more consumers.
                            </li>
                            <li>
                              <strong className="font-semibold text-slate-900">Response inputs:</strong> place connected values
                              into the final response payload. Use
                              Unpack Object to expose nested object fields as separate
                              typed pins, or Pack Object to combine separate values
                              into one object.
                            </li>
                          </ul>
                        </DocCard>
                        <DocCard title="Values and types">
                          Each output pin has its own runtime channel. Every new
                          value replaces that channel&apos;s previous value, including
                          arrays and objects. MCP Action nodes expose structured
                          results and JSON text content through their response pin.
                          Response nodes return connected values directly and fail
                          explicitly when a required value is unavailable.
                        </DocCard>
                      </div>
                    </>
                  )}

                  {activeSection === "prompting" && (
                    <>
                      <DocHeader title="Prompt Engineering Best Practices" description="Agents reason with LLMs. Skills should keep deterministic work explicit and observable." />
                      <div className="grid gap-2">
                        <DocCard title="Role Definition">
                          <p>
                            Set clear boundaries for each Agent.
                            Define its purpose, constraints, and when it should
                            delegate to another layer.
                          </p>
                          <pre className={`${PRE_CLASS} mt-2.5 whitespace-pre-wrap`}>
                            {`"You are a support triage agent. Classify the request,
choose the right assigned skill, and do not invent results outside tool output."`}
                          </pre>
                        </DocCard>
                        <DocCard title="Tool Delegation">
                          Remind Agents that they are <em>managers</em>. They
                          should delegate repeatable or artifact-producing work to
                          Skills rather than trying to complete it entirely in
                          free-form chat.
                        </DocCard>
                        <DocCard title="Routing Logic (Path Selectors)">
                          <p>
                            Connect the exact values a Path Selector needs, insert those
                            inputs into its natural-language criteria, and order the
                            routes by priority. Only the first clearly matching route
                            runs. The Otherwise output runs only when no route
                            matches or evaluation fails.
                          </p>
                          <pre className={`${PRE_CLASS} mt-2.5`}>
                            {`"User sentiment is negative" OR "priority == 'high' and
                        language == 'es'"`}
                          </pre>
                        </DocCard>
                        <DocCard title="Model Configuration">
                          All Skills use GPT-6 Luna. Reasoning defaults to none
                          and can be set from low through maximum. Individual Tool
                          nodes can override the Skill&apos;s reasoning level and
                          runtime limits.
                        </DocCard>
                        <DocCard title="Live Configuration">
                          Playgrounds test the editor configuration. Direct APIs run saved resources and resolve the current attached Skills, Tools, and MCP Servers on every request.
                        </DocCard>
                      </div>
                    </>
                  )}

                  {activeSection === "api" && (
                    <>
                      <DocHeader title="API & Integration Reference" description="Compose released Skills and Agents in Apps, then test the working composition or publish a frozen production version." />
                      <ul className={`${DOC_CARD_CLASS} m-0 grid list-disc gap-2 pl-9 text-pane-body leading-relaxed text-slate-700 marker:text-slate-400`}>
                        <li><code className={INLINE_CODE_CLASS}>POST /api/apps/[appId]/preview/[entryPointId]/run</code> follows the current saved App composition.</li>
                        <li><code className={INLINE_CODE_CLASS}>POST /api/apps/[appId]/releases/[version]/[entryPointId]/run</code> executes the frozen App release, named by version such as v2 or by release ID.</li>
                        <li>Skills return completed/interrupted JSON; Agents stream message, skill_interrupt, done, and error events.</li>
                        <li>Send threadId and input. Resume with the returned runId and interruptId in a resume object containing data. Do not submit graph state.</li>
                        <li>Browser requests use the owner session and a trusted origin. Server requests use an App bearer credential, scoped to preview or a release and permitted entry points.</li>
                        <li>Supply declared connection headers in mcpHeaders, keyed by connection ID. Shared credentials rotate independently of release configuration.</li>
                        <li>Changing a preview composition requires a new conversation. Production V1 and V2 remain independent. Requests allow 20 runs per minute per principal; HTTP 429 includes Retry-After.</li>
                        <li>Old direct Skill/Agent run routes return HTTP 410. Internal working and exact-release testing remains available in Playground.</li>
                      </ul>
                    </>
                  )}

                  {activeSection === "troubleshooting" && (
                    <>
                      <DocHeader title="Troubleshooting & FAQs" description="Common issues and how to resolve them." />
                      <div className="grid gap-2">
                        {faqs.map((faq, idx) => (
                          <details
                            key={idx}
                            className="group rounded-[10px] border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)] [&_summary::-webkit-details-marker]:hidden"
                          >
                            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-[10px] px-4 py-2.5 text-pane-body font-[650] text-slate-900 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500">
                              <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-90" />
                              {faq.question}
                            </summary>
                            <p className="px-4 pb-3.5 pl-10 text-pane-body leading-relaxed text-slate-600">
                              {faq.answer}
                            </p>
                          </details>
                        ))}
                      </div>
                    </>
                  )}

                  {activeSection === "shortcuts" && (
                    <>
                      <DocHeader title="Keyboard Shortcuts" description="Speed up your workflow in the Skill Canvas." />
                      <ShortcutsTable shortcuts={shortcuts} withHeader />
                    </>
                  )}
                </>
              )}
            </div>
          </main>
        )}
      </div>
    </WorkspaceFrame>
  );
}

function TaxonomyCard({ item }: { item: { title: string; job: string; description: string; icon: ReactNode; bg: string; border: string } }) {
  return <div className={DOC_CARD_CLASS}>
    <div className="flex items-center gap-2.5">
      <span aria-hidden="true" className={`grid h-7 w-7 shrink-0 place-items-center rounded-[7px] border ${item.bg} ${item.border}`}>{item.icon}</span>
      <h3 className={DOC_CARD_TITLE_CLASS}>{item.title}</h3>
    </div>
    <p className="mt-2.5 text-pane-body font-semibold text-slate-800">{item.job}</p>
    <p className={DOC_CARD_BODY_CLASS}>{item.description}</p>
  </div>;
}

function ShortcutsTable({ shortcuts, withHeader = false }: { shortcuts: Array<{ action: string; keys: string }>; withHeader?: boolean }) {
  return <div className="overflow-hidden rounded-[10px] border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)]">
    <table className="w-full text-left text-pane-body">
      {withHeader && <thead className={DOC_TABLE_HEAD_CLASS}>
        <tr>
          <th className="px-4 py-2 font-semibold">Action</th>
          <th className="px-4 py-2 font-semibold">Shortcut</th>
        </tr>
      </thead>}
      <tbody className="divide-y divide-slate-100 text-slate-700">
        {shortcuts.map((sc, idx) => (
          <tr key={idx}>
            <td className="px-4 py-2.5 font-medium">{sc.action}</td>
            <td className="px-4 py-2.5"><kbd className={KBD_CLASS}>{sc.keys}</kbd></td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>;
}

import type { Parent, Root, RootContent } from "mdast";
import ReactMarkdown, { type Components } from "react-markdown";
import { rehypeLinkify } from "@/src/components/shared/LinkifiedText";

// Notes written as plain lines keep their line breaks, as they did before Markdown rendering.
function remarkLineBreaks() {
  return (tree: Root) => {
    function visit(parent: Parent) {
      const children: RootContent[] = [];
      for (const child of parent.children) {
        if (child.type === "text" && child.value.includes("\n")) {
          child.value.split("\n").forEach((value, index) => {
            if (index > 0) children.push({ type: "break" });
            if (value) children.push({ type: "text", value });
          });
        } else {
          if ("children" in child) visit(child);
          children.push(child);
        }
      }
      parent.children = children as Parent["children"];
    }
    visit(tree);
  };
}

const components: Components = {
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
  // Notes never load remote images; the alt text stands in for them.
  img: ({ alt }) => alt ?? null,
};

/**
 * Release notes as basic Markdown: paragraphs, lists, emphasis, code, links,
 * and headings. Raw HTML stays escaped and images show as their alt text.
 */
export function ReleaseNotes({ children }: { children: string }) {
  return <div className="prose prose-sm prose-slate max-w-[68ch] text-pane-body leading-relaxed text-slate-700 prose-headings:mb-1 prose-headings:mt-3 prose-headings:text-pane-body prose-headings:font-[650] prose-headings:text-slate-900 prose-p:my-1.5 prose-a:text-[var(--entity-700)] prose-code:font-mono prose-code:before:content-none prose-code:after:content-none prose-pre:rounded-[7px] prose-ol:my-1.5 prose-ul:my-1.5 prose-li:my-0.5 [&>:first-child]:mt-0 [&>:last-child]:mb-0">
    <ReactMarkdown components={components} remarkPlugins={[remarkLineBreaks]} rehypePlugins={[rehypeLinkify]}>{children}</ReactMarkdown>
  </div>;
}

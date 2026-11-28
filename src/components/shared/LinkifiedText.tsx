import type { Element, Root, RootContent, Text } from "hast";

type TextPart = { text: string; href?: string };

function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  const pattern = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
  let offset = 0;

  for (const match of text.matchAll(pattern)) {
    let url = match[0];
    // Leave sentence punctuation and unmatched closing brackets outside links.
    while (url) {
      const last = url.at(-1)!;
      const opening = { ")": "(", "]": "[", "}": "{" }[last];
      if (
        /[.,;:!?]/.test(last) ||
        (opening && url.split(last).length > url.split(opening).length)
      ) {
        url = url.slice(0, -1);
      } else {
        break;
      }
    }

    const href = /^www\./i.test(url) ? `https://${url}` : url;
    try {
      if (!new URL(href).hostname) continue;
    } catch {
      continue;
    }

    if (match.index > offset) {
      parts.push({ text: text.slice(offset, match.index) });
    }
    parts.push({ text: url, href });
    offset = match.index + url.length;
  }

  if (offset < text.length) parts.push({ text: text.slice(offset) });
  return parts;
}

export function LinkifiedText({ text }: { text: string }) {
  return splitLinks(text).map((part, index) =>
    part.href ? (
      <a
        key={index}
        href={part.href}
        target="_blank"
        rel="noopener noreferrer"
        className="underline underline-offset-2 break-words"
      >
        {part.text}
      </a>
    ) : (
      part.text
    )
  );
}

// Linkify Markdown text without rewriting existing links or code. Playground
// code renderers handle their own strings (including structured JSON output).
export function rehypeLinkify() {
  return (tree: Root) => {
    function visit(parent: Root | Element) {
      parent.children = parent.children.flatMap((child): RootContent[] => {
        if (child.type === "element") {
          if (!["a", "code", "pre"].includes(child.tagName)) visit(child);
          return [child];
        }
        if (child.type !== "text") return [child];

        return splitLinks(child.value).map((part): Element | Text =>
          part.href
            ? {
                type: "element",
                tagName: "a",
                properties: { href: part.href },
                children: [{ type: "text", value: part.text }],
              }
            : { type: "text", value: part.text }
        );
      });
    }
    visit(tree);
  };
}

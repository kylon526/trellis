// Tool prompts use f-string templates: `{name}` inserts a value and `{{`/`}}`
// insert literal braces. These rules match the LangChain PromptTemplate format
// that stored Tool prompts were written for, so existing prompts render the same.

type TemplateNode = { type: "literal"; text: string } | { type: "variable"; name: string };

export function parsePromptTemplate(template: string): TemplateNode[] {
  const nodes: TemplateNode[] = [];
  let index = 0;
  while (index < template.length) {
    const char = template[index];
    const next = template[index + 1];
    if (char === "{" && next === "{") {
      nodes.push({ type: "literal", text: "{" });
      index += 2;
    } else if (char === "}" && next === "}") {
      nodes.push({ type: "literal", text: "}" });
      index += 2;
    } else if (char === "{") {
      const close = template.indexOf("}", index);
      if (close < 0) throw new Error("Unclosed '{' in template.");
      nodes.push({ type: "variable", name: template.slice(index + 1, close) });
      index = close + 1;
    } else if (char === "}") {
      throw new Error("Single '}' in template.");
    } else {
      const brace = template.slice(index).search(/[{}]/);
      const end = brace < 0 ? template.length : index + brace;
      nodes.push({ type: "literal", text: template.slice(index, end) });
      index = end;
    }
  }
  return nodes;
}

/** Strings are inserted as written and other values as JSON. A missing variable is an error. */
export function renderPromptTemplate(nodes: TemplateNode[], values: Record<string, unknown>) {
  return nodes.map(node => {
    if (node.type === "literal") return node.text;
    if (!(node.name in values)) throw new Error(`(f-string) Missing value for input ${node.name}`);
    const value = values[node.name];
    return typeof value === "string" ? value : JSON.stringify(value);
  }).join("");
}

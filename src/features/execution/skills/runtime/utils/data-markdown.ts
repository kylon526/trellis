// Deterministic Markdown layout for structured file-export data. No model is involved:
// the same value always produces the same document.

const MAX_HEADING_DEPTH = 4;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isScalar = (value: unknown) => !Array.isArray(value) && !isRecord(value);

/** `customer_name` and `customerName` both become "Customer name". */
export function humanizeKey(key: string) {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : key;
}

function scalarText(value: unknown) {
  if (value === null || value === undefined) return "None";
  if (typeof value === "string") return value;
  return String(value);
}

const isEmpty = (value: unknown) =>
  (Array.isArray(value) && value.length === 0) || (isRecord(value) && Object.keys(value).length === 0);

function heading(depth: number, text: string) {
  return depth <= MAX_HEADING_DEPTH ? `${"#".repeat(depth)} ${text}` : `**${text}**`;
}

function renderValue(value: unknown, depth: number): string[] {
  if (isScalar(value)) return [scalarText(value)];
  if (isEmpty(value)) return ["None"];

  if (Array.isArray(value)) {
    if (value.every(isScalar)) return [value.map(item => `- ${scalarText(item)}`).join("\n")];
    return value.flatMap((item, index) => [heading(depth, `Item ${index + 1}`), ...renderValue(item, depth + 1)]);
  }

  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => {
    const label = humanizeKey(key);
    if (isScalar(child) || isEmpty(child)) {
      return [`**${label}:** ${isEmpty(child) ? "None" : scalarText(child)}`];
    }
    return [heading(depth, label), ...renderValue(child, depth + 1)];
  });
}

/**
 * Lays out structured data as Markdown: object fields become headings or
 * `**Label:** value` lines, scalar arrays become bullet lists, and arrays of
 * objects become numbered item sections. String values pass through as Markdown.
 */
export function renderDataAsMarkdown(value: unknown): string {
  return renderValue(value, 2).join("\n\n");
}

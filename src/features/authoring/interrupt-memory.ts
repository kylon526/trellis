export function getInterruptMemoryKey(label: unknown, fallback = "human_input") {
  const source = typeof label === "string" && label.trim() ? label : fallback;
  const key = source
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  return key || fallback;
}

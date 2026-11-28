export class TagValidationError extends Error {
  constructor() { super("Tags must be an array of strings."); this.name = "TagValidationError"; }
}

export function normalizeTags(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some(tag => typeof tag !== "string")) throw new TagValidationError();
  return [...new Set(value.map(tag => tag.trim().toLowerCase()).filter(Boolean))].sort();
}

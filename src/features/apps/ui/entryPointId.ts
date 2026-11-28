const MAX_LENGTH = 63;

/**
 * URL-safe entry point identifier derived from a resource name, unique among
 * `taken` (matches `[a-z][a-z0-9-]{0,62}`). Callers store the result on the
 * entry point; it is never re-derived when the resource is later renamed.
 */
export function entryPointIdFor(name: string, taken: Iterable<string>) {
  const used = new Set(taken);
  let base = name.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (!/^[a-z]/.test(base)) base = base ? `entry-${base}` : "entry";
  const fit = (value: string, room: number) => value.slice(0, room).replace(/-+$/, "");
  base = fit(base, MAX_LENGTH);
  if (!used.has(base)) return base;
  for (let number = 2; ; number++) {
    const suffix = `-${number}`;
    const candidate = `${fit(base, MAX_LENGTH - suffix.length)}${suffix}`;
    if (!used.has(candidate)) return candidate;
  }
}

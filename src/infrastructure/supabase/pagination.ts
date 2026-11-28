// PostgREST caps each response at `max_rows` (supabase/config.toml), silently truncating larger results.
const PAGE_SIZE = 1000;

type Page<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

/**
 * Reads every row of a query one `max_rows` page at a time. The query must have a
 * total, stable order (end with a unique column) so rows do not shift between pages.
 */
export async function fetchAllPages<T>(fetchPage: (from: number, to: number) => Page<T>): Promise<{ data: T[]; error: null } | { data: null; error: unknown }> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await fetchPage(from, from + PAGE_SIZE - 1);
    if (error || !data) return { data: null, error: error ?? new Error("Query returned no data.") };
    rows.push(...data);
    if (data.length < PAGE_SIZE) return { data: rows, error: null };
  }
}

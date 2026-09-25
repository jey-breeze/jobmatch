/**
 * PostgREST returns at most this many rows per request, whatever the query
 * asks for, and says nothing when it cuts the rest: a list that should hold
 * 1,041 rows silently arrives with 1,000.
 */
export const POSTGREST_MAX_ROWS = 1000;

/**
 * Reads every row of a query, a page at a time. `page` builds the query for
 * one range; give it an order that is total (end with a unique column), or
 * rows can swap between pages and be read twice or not at all.
 *
 *   const { data, error } = await selectAll((from, to) =>
 *     supabase.from('job_feed').select('job_id, score').eq('user_id', id)
 *       .order('score', { ascending: false }).order('job_id').range(from, to));
 */
export async function selectAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = [];
  for (let from = 0; ; from += POSTGREST_MAX_ROWS) {
    const { data, error } = await page(from, from + POSTGREST_MAX_ROWS - 1);
    if (error) return { data: rows, error };
    rows.push(...(data ?? []));
    if (!data || data.length < POSTGREST_MAX_ROWS) return { data: rows, error: null };
  }
}

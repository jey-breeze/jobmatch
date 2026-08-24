/**
 * Pure calendar-date math. Separate from `timezone.ts` because that module
 * reads cookies via `next/headers` and so can't be imported into a client
 * bundle; this can, and the Network chip needs it client-side.
 */

/**
 * Whole calendar days from `from` to `to`, both YYYY-MM-DD (a longer ISO
 * timestamp is accepted — only the date part is read). Signed: negative when
 * `to` precedes `from`. The single day-difference helper for follow-up dates,
 * shared by Home's "Needs you" and the Network chip so the two cannot drift.
 */
export function daysBetweenDates(from: string, to: string): number {
  const [fy, fm, fd] = from.slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = to.slice(0, 10).split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86_400_000);
}

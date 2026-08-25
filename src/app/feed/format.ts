/** Presentation helpers shared by the feed UI. Pure, no I/O. */

/** Hours per year the annualization assumes: 40/week, 52 weeks. */
const HOURS_PER_YEAR = 2080;

/**
 * Pay, shown the way the posting stated it.
 *
 * `min`/`max` are always annualized so the app can compare on one scale, but a
 * job advertised at "$18/hr" is shown as $18/hr. Displaying the $37,440 we
 * derived would put a figure in front of the candidate that no employer wrote,
 * and x2080 assumes full-time year-round work that a contract or part-time role
 * may not involve. The multiplier is exact, so dividing back out recovers the
 * posted rate.
 */
export function formatSalary(
  min: number | null,
  max: number | null,
  currency: string | null,
  period: string | null = 'year',
): string {
  if (min == null && max == null) return 'Not listed';

  const hourly = period === 'hour';
  const fmt = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency ?? 'USD',
    maximumFractionDigits: hourly ? 2 : 0,
  });

  const scale = (n: number) => (hourly ? n / HOURS_PER_YEAR : n);
  const suffix = hourly ? '/hr' : '';

  if (min != null && max != null && min !== max) {
    return `${fmt.format(scale(min))} – ${fmt.format(scale(max))}${suffix}`;
  }
  return `${fmt.format(scale(min ?? max ?? 0))}${suffix}`;
}

/**
 * Relative age of a listing — "Today", "3 days ago", "2 months ago". Stays
 * relative even for old listings (an absolute date reads as noise; a relative
 * one makes staleness obvious at a glance). Returns 'Date unknown' for a
 * missing or unparseable value rather than inventing one — `posted_at` is null
 * or garbage on some sources, and a confidently-wrong "Posted 6 years ago"
 * label erodes trust in the number.
 *
 * Note this is purely informational: the feed only shows jobs still open on
 * their board (staleness reconciliation closes anything not re-seen within the
 * window), so an old age here means old-but-still-live, not likely-filled.
 */
export function formatAge(iso: string | null): string {
  if (!iso) return 'Date unknown';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Date unknown';

  const days = Math.floor((Date.now() - date.getTime()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 30) {
    const weeks = Math.floor(days / 7);
    return weeks === 1 ? '1 week ago' : `${weeks} weeks ago`;
  }
  if (days < 365) {
    const months = Math.floor(days / 30);
    return months === 1 ? '1 month ago' : `${months} months ago`;
  }
  const years = Math.floor(days / 365);
  return years === 1 ? '1 year ago' : `${years} years ago`;
}

/**
 * Compact posted-age for the row's fixed age column: "3d", "2w", "5mo", "1y",
 * or "Today". The long `formatAge` reads well in a sentence; a fixed 86px
 * column needs the terse form.
 */
export function formatAgeShort(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const days = Math.floor((Date.now() - date.getTime()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days < 7) return `${days}d`;
  if (days < 30) return `${Math.floor(days / 7)}w`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
}

/**
 * Whether a listing arrived today, for the row's "New" flag. Keyed on
 * `first_seen_at` (when ingestion first saw it) rather than `posted_at` (what
 * the board claims), because "new to your feed" is the honest reading and it
 * matches the header's "N new today", which counts the same field.
 */
export function isNewToday(firstSeenAt: string | null, todayLocal: string): boolean {
  if (!firstSeenAt) return false;
  return firstSeenAt.slice(0, 10) === todayLocal;
}

/** Presentation helpers shared by the feed UI. Pure, no I/O. */

export function formatSalary(
  min: number | null,
  max: number | null,
  currency: string | null,
): string {
  if (min == null && max == null) return 'Not listed';

  const fmt = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency ?? 'USD',
    maximumFractionDigits: 0,
  });

  if (min != null && max != null && min !== max) {
    return `${fmt.format(min)} – ${fmt.format(max)}`;
  }
  return fmt.format(min ?? max ?? 0);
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

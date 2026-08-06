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

export function formatDate(iso: string | null): string {
  if (!iso) return 'Unknown date';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown date';

  const ageDays = Math.floor((Date.now() - date.getTime()) / 86_400_000);
  if (ageDays <= 0) return 'Today';
  if (ageDays === 1) return 'Yesterday';
  if (ageDays < 14) return `${ageDays} days ago`;

  return new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(date);
}

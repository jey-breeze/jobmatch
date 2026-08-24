import { cx } from '@/components/ui';

/** First letters of the first two words, e.g. "Dana Kessler" -> "DK". */
export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');
}

/**
 * Initials on accent-soft. No photos, no logos — the handoff is firm that at
 * 30 rows anything richer is noise, and initials never fail to load.
 * `hidden sm:flex`: avatars drop below 560px, where the row goes two-line.
 */
export function ContactAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        'hidden h-9 w-9 shrink-0 items-center justify-center rounded-full bg-accent-soft',
        'text-[13px] font-bold text-accent-dark sm:flex',
        className,
      )}
    >
      {initialsOf(name)}
    </span>
  );
}

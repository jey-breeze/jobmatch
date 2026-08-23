'use client';

import { cx } from '@/components/ui';

/**
 * A value in a list: a title, a skill, an industry, a location.
 *
 * Every list value in Settings is a chip. Comma-separated text inputs were the
 * alternative and they lose on every count: no way to remove one value without
 * retyping the rest, no way to tell a comma in a value from a separator, and
 * no keyboard target for a single entry.
 *
 * The remove control is its own button rather than a click target on the chip,
 * so a keyboard user can reach it and a mouse user cannot delete a value by
 * misclicking the label.
 */
export function Chip({
  label,
  onRemove,
  removeLabel,
}: {
  label: string;
  /** Omit for a read-only chip. */
  onRemove?: () => void;
  /** Defaults to `Remove {label}`. Pass when the label alone is ambiguous. */
  removeLabel?: string;
}) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-accent-soft px-2 py-1 text-[12.5px] font-semibold text-accent-dark">
      <span className="min-w-0 truncate">{label}</span>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel ?? `Remove ${label}`}
          className={cx(
            'shrink-0 rounded-[3px] leading-none opacity-70 transition hover:opacity-100',
            'focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
          )}
        >
          <span aria-hidden="true">&times;</span>
        </button>
      ) : null}
    </span>
  );
}

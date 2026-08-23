'use client';

import { cx } from '@/components/ui';

/**
 * An on/off choice from a fixed set: a seniority level, a remote mode, a
 * company size, a deal-breaker.
 *
 * A `button` with `aria-pressed` rather than a checkbox, because these read as
 * filters rather than as form fields, and a checkbox's native chrome fights
 * the chip shape at this size. The tradeoff is that the pressed state has to
 * be announced explicitly, which `aria-pressed` does.
 *
 * `tone="danger"` is for deal-breakers, where selecting one is asking for
 * fewer jobs, not more.
 */
export function ToggleChip({
  label,
  pressed,
  tone = 'accent',
  onToggle,
}: {
  label: string;
  pressed: boolean;
  tone?: 'accent' | 'danger';
  onToggle: () => void;
}) {
  const on =
    tone === 'danger'
      ? 'border-bad-line bg-bad-bg text-bad-ink'
      : 'border-accent bg-accent-soft text-accent-dark';

  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onToggle}
      className={cx(
        'rounded-lg border px-2.5 py-1.5 text-[12.5px] font-semibold transition',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
        pressed ? on : 'border-border bg-surface text-foreground hover:bg-background',
      )}
    >
      {label}
    </button>
  );
}

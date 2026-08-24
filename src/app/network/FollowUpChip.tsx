'use client';

import { cx } from '@/components/ui';
import type { ChipState } from './follow-up';

/**
 * The signature element: one chip per row, four states, one geometry. Only
 * fill and weight change between states — never a second pill beside it.
 *
 * The `none` state is a button, because setting a follow-up is an action; the
 * other three are static labels. That difference is why this takes an
 * `onSetFollowUp` and renders a button only when there is nothing to show.
 */
const BASE =
  'shrink-0 whitespace-nowrap rounded-full px-[11px] py-1 text-[11.5px] font-bold tabular-nums';

export function FollowUpChip({
  state,
  label,
  onSetFollowUp,
}: {
  state: ChipState;
  label: string;
  onSetFollowUp?: () => void;
}) {
  if (state === 'none') {
    return (
      <button
        type="button"
        onClick={onSetFollowUp}
        className={cx(
          BASE,
          'border border-dashed border-border-strong font-medium text-muted transition',
          'hover:border-accent hover:text-accent-dark',
          'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent',
        )}
      >
        + set follow-up
      </button>
    );
  }

  const tone =
    state === 'overdue'
      ? 'bg-bad-bg text-bad-ink'
      : state === 'due'
        ? 'bg-accent-soft text-accent-dark'
        : 'border border-border bg-background text-muted';

  return <span className={cx(BASE, tone)}>{label}</span>;
}

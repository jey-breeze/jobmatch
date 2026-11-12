'use client';

import { cx } from '@/components/ui';
import type { DenyReason } from '@/lib/types';
import { DENY_REASON_LABELS } from './reason-tags';

/**
 * The deny reasons as a row of chips. Each is a toggle (aria-pressed), so the
 * same row serves the bulk bar, where several can be picked before denying,
 * and the card, where one tap saves the deny with that reason.
 */
export function DenyReasonChips({
  selected,
  onToggle,
  disabled = false,
}: {
  selected: ReadonlySet<DenyReason>;
  onToggle: (reason: DenyReason) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {DENY_REASON_LABELS.map(({ key, label }) => {
        const on = selected.has(key);
        return (
          <button
            key={key}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() => onToggle(key)}
            className={cx(
              'rounded-full border px-2.5 py-1 text-[12px] font-semibold transition duration-120',
              'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:opacity-50',
              on
                ? 'border-bad-line bg-bad-bg text-bad-ink'
                : 'border-border-strong bg-surface text-foreground hover:border-bad-line hover:bg-bad-bg',
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Shown on the card for the few seconds a deny waits before it's saved: say
 * why (optional, one tap saves it) or undo it.
 */
export function DenyReasonPrompt({
  onPick,
  onUndo,
}: {
  onPick: (reason: DenyReason) => void;
  onUndo: () => void;
}) {
  return (
    <div role="status" className="w-full rounded-xl border border-bad-line bg-bad-bg px-3 py-2.5">
      <div className="mb-2 flex items-baseline gap-2">
        <p className="m-0 text-[13px] font-bold text-bad-ink">Denied.</p>
        <p className="m-0 text-[12.5px] text-ink-2">Why? Optional, and it helps Weavio skip jobs like this.</p>
        <button
          type="button"
          onClick={onUndo}
          className="ml-auto rounded-[3px] text-[12.5px] font-bold text-bad-ink underline underline-offset-2 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Undo
        </button>
      </div>
      <DenyReasonChips selected={new Set()} onToggle={onPick} />
    </div>
  );
}

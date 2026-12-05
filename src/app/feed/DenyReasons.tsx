'use client';

import { useEffect, useRef } from 'react';
import { cx } from '@/components/ui';
import type { DenyReason } from '@/lib/types';
import { DENY_REASON_LABELS } from './reason-tags';

/**
 * The deny reasons as a row of chips. Each is a toggle (aria-pressed), so the
 * same row serves the bulk bar, where several can be picked before denying,
 * and the card, where one tap denies with that reason.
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
 * The card's Deny asks first: pick a reason and the job is denied with it, or
 * deny without one. Nothing is denied until then, and nothing times out, so
 * the question can't vanish before it's answered (it used to show for six
 * seconds after the deny and was easy to miss). Escape or Cancel closes it.
 */
export function DenyReasonAsk({
  onPick,
  onSkip,
  onCancel,
}: {
  onPick: (reason: DenyReason) => void;
  onSkip: () => void;
  onCancel: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLButtonElement>('button[aria-pressed]')?.focus();
  }, []);

  return (
    <div
      ref={box}
      role="group"
      aria-labelledby="deny-ask-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onCancel();
      }}
      className="w-full rounded-xl border border-bad-line bg-bad-bg px-3 py-2.5"
    >
      {/* On a phone the helper drops to its own line, under the title and Cancel. */}
      <div className="mb-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <p id="deny-ask-title" className="m-0 whitespace-nowrap text-[13px] font-bold text-bad-ink">
          Why deny this job?
        </p>
        <p className="order-last m-0 basis-full text-[12.5px] text-ink-2 sm:order-none sm:basis-auto">
          It helps Weavio skip jobs like this.
        </p>
        <button
          type="button"
          onClick={onCancel}
          className="ml-auto rounded-[3px] text-[12.5px] font-bold text-ink-2 underline underline-offset-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Cancel
        </button>
      </div>
      <DenyReasonChips selected={new Set()} onToggle={onPick} />
      <button
        type="button"
        onClick={onSkip}
        className="mt-2 rounded-[3px] text-[12.5px] font-semibold text-bad-ink underline underline-offset-2 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        Deny without a reason
      </button>
    </div>
  );
}

/**
 * After the deny, for the few seconds before it's saved: what was recorded,
 * and Undo. Denying a dream company's job as "Not this company" also offers
 * to take the company off the list, rather than keeping both opinions.
 */
export function DenyUndo({
  reason,
  onUndo,
  dreamCompany,
  onRemoveDream,
}: {
  reason: DenyReason | null;
  onUndo: () => void;
  /** The company's name, when the job is at a dream company. */
  dreamCompany?: string;
  onRemoveDream?: () => void;
}) {
  const label = reason ? DENY_REASON_LABELS.find((r) => r.key === reason)?.label : null;
  const offerRemove = reason === 'wrong_company' && dreamCompany && onRemoveDream;
  return (
    <div
      role="status"
      className="flex w-full flex-wrap items-baseline gap-x-2 gap-y-1 rounded-xl border border-bad-line bg-bad-bg px-3 py-2.5"
    >
      <p className="m-0 text-[13px] font-bold text-bad-ink">Denied.</p>
      {label ? <p className="m-0 text-[12.5px] text-ink-2">{label}</p> : null}
      {offerRemove ? (
        <button
          type="button"
          onClick={onRemoveDream}
          className="order-last basis-full rounded-[3px] text-left text-[12.5px] font-semibold text-bad-ink underline underline-offset-2 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Also take {dreamCompany} off your dream companies
        </button>
      ) : null}
      <button
        type="button"
        onClick={onUndo}
        className="ml-auto rounded-[3px] text-[12.5px] font-bold text-bad-ink underline underline-offset-2 hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        Undo
      </button>
    </div>
  );
}

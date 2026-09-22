'use client';

import { cx } from '@/components/ui';
import type { EntitlementStatus } from '@/lib/entitlements/status';

/**
 * The pre-session screen: the contract stated plainly, the meter, and the two
 * ways in (a full session or a single-question drill). Voice is shown but
 * disabled until Step 15 wires it up.
 */
export function PreSession({
  status,
  priorSessionCount,
  starting,
  onStart,
}: {
  status: EntitlementStatus;
  priorSessionCount: number;
  starting: boolean;
  onStart: (kind: 'session' | 'drill') => void;
}) {
  const remaining = status.remaining;

  return (
    <div className="rounded-2xl border border-border bg-surface p-6">
      <h2 className="text-base font-semibold text-foreground">
        {priorSessionCount > 0 ? 'Practice again for this role' : 'Practice for this interview'}
      </h2>
      <ul className="mt-3 space-y-1.5 text-[13.5px] text-muted">
        <li>About 15 minutes, 8 questions.</li>
        <li>Half come from where your resume and this role do not yet line up.</li>
        <li>Pause any time, or ask for a moment to think. No clock pressure.</li>
        <li>You type your answers this time. Speaking out loud is coming soon.</li>
      </ul>

      <p className="mt-4 text-[12.5px] text-muted">
        {remaining} of {status.limit} practice sessions left this month
        {status.resetsOn ? <> · resets {status.resetsOn}</> : null}
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          disabled={starting}
          onClick={() => onStart('session')}
          className="flex items-center justify-center gap-2 rounded-xl bg-[linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] px-5 py-2 text-sm font-bold text-accent-fg shadow-sm transition duration-120 hover:brightness-105 active:translate-y-px disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          {starting ? 'Starting…' : 'Start practice'}
        </button>
        <button
          type="button"
          disabled={starting}
          onClick={() => onStart('drill')}
          className="rounded-xl border border-border bg-surface px-4 py-2 text-[13px] font-semibold text-foreground transition duration-120 hover:bg-background disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Practice one question
        </button>
        <span
          className={cx(
            'inline-flex items-center rounded-xl border border-dashed border-border px-4 py-2 text-[13px] font-medium text-muted',
          )}
          aria-disabled="true"
          title="Voice practice is coming"
        >
          🎙 Voice practice is coming
        </span>
      </div>
    </div>
  );
}

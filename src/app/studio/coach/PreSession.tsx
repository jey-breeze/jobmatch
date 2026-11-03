'use client';

import type { CoachMode } from '@/lib/types';
import type { EntitlementStatus } from '@/lib/entitlements/status';

/**
 * The pre-session screen: the contract stated plainly, the meter, and the ways
 * in — a full session or a single-question drill, in text or (when the server
 * has voice keys) by voice.
 */
export function PreSession({
  status,
  drillRemaining,
  priorSessionCount,
  starting,
  voiceEnabled,
  general = false,
  onStart,
}: {
  status: EntitlementStatus;
  drillRemaining: number;
  priorSessionCount: number;
  starting: boolean;
  voiceEnabled: boolean;
  /** General practice: no job, so the copy can't talk about "this role". */
  general?: boolean;
  onStart: (kind: 'session' | 'drill', mode: CoachMode) => void;
}) {
  const remaining = status.remaining;
  const drillAvailable = drillRemaining > 0;

  return (
    <div className="rounded-2xl border border-border bg-surface p-6">
      <h2 className="text-base font-semibold text-foreground">
        {general
          ? priorSessionCount > 0
            ? 'Practice again'
            : 'Practice for any interview'
          : priorSessionCount > 0
            ? 'Practice again for this role'
            : 'Practice for this interview'}
      </h2>
      <ul className="mt-3 space-y-1.5 text-[13.5px] text-muted">
        <li>About 15 minutes, 8 questions.</li>
        <li>
          {general
            ? 'Some come from your resume; the rest are questions most interviews ask.'
            : 'Half come from where your resume and this role do not yet line up.'}
        </li>
        <li>Pause any time, or ask for a moment to think. No clock pressure.</li>
        <li>
          {voiceEnabled
            ? 'Answer by typing, or out loud with the microphone. Voice records only while you are answering and is never stored.'
            : 'You type your answers this time. Speaking out loud is coming soon.'}
        </li>
      </ul>

      <div className="mt-4 space-y-0.5 text-[12.5px] text-muted">
        <p>
          {remaining} of {status.limit} practice sessions left this month
          {status.resetsOn ? <>, resets {status.resetsOn}</> : null}
        </p>
        {drillAvailable ? <p>{drillRemaining} quick drill available</p> : null}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          disabled={starting}
          onClick={() => onStart('session', 'text')}
          className="flex items-center justify-center gap-2 rounded-xl bg-[linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] px-5 py-2 text-sm font-bold text-accent-fg shadow-sm transition duration-120 hover:brightness-105 active:translate-y-px disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          {starting ? 'Starting…' : 'Start practice'}
        </button>
        {voiceEnabled && (
          <button
            type="button"
            disabled={starting}
            onClick={() => onStart('session', 'voice')}
            className="flex items-center justify-center gap-2 rounded-xl border border-accent/40 bg-accent-soft px-4 py-2 text-[13px] font-bold text-accent-dark transition duration-120 hover:brightness-[.98] active:translate-y-px disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            <span aria-hidden="true">🎙</span> Practice out loud
          </button>
        )}
        <button
          type="button"
          disabled={starting || !drillAvailable}
          onClick={() => onStart('drill', 'text')}
          title={drillAvailable ? undefined : 'Your one quick drill has been used'}
          className="rounded-xl border border-border bg-surface px-4 py-2 text-[13px] font-semibold text-foreground transition duration-120 hover:bg-background disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Practice one question
        </button>
      </div>

      {/* Says more is on the way; names no features and promises no dates,
          the same rule as the studio's "Coming soon" pages. */}
      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-accent">
          More coming soon
        </span>
        <p className="text-[12.5px] text-muted">We&apos;re still building the coach, with more ways to practice on the way.</p>
      </div>
    </div>
  );
}

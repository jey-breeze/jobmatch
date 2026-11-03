/**
 * Minimal shared UI primitives. Server-safe (no 'use client') — these are
 * presentational only. Keep them small; feature-specific UI belongs with its route.
 *
 * All colors come from the Loom tokens (accent / success / warning / danger),
 * so every primitive is theme-aware without `dark:` overrides.
 */
import type { ComponentProps, ReactNode } from 'react';

function cx(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(' ');
}

/** Soft, warm floating-card shadow (barely visible in dark, where the border carries it). */
const CARD_SHADOW = 'shadow-[0_1px_2px_rgba(42,35,32,0.04),0_12px_28px_-16px_rgba(42,35,32,0.18)]';

export function Card({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cx(
        'rounded-2xl border border-border/70 bg-surface p-5',
        CARD_SHADOW,
        className,
      )}
      {...props}
    />
  );
}

type ButtonProps = ComponentProps<'button'> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
};

export function Button({
  variant = 'primary',
  size = 'md',
  className,
  ...props
}: ButtonProps) {
  const variants = {
    // Clay gradient — the signature Weavio primary.
    primary:
      'text-accent-fg [background-image:linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] shadow-[0_1px_2px_rgba(42,35,32,0.15)] hover:brightness-105 active:brightness-95',
    secondary: 'border border-border bg-surface hover:bg-background',
    ghost: 'hover:bg-border/50',
    danger: 'border border-danger/40 text-danger hover:bg-danger/10',
  };
  return (
    <button
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold transition',
        'disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-4 py-2.5 text-sm',
        variants[variant],
        className,
      )}
      {...props}
    />
  );
}

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      className={cx(
        'w-full rounded-xl border border-border bg-surface px-3 py-2 text-sm',
        'outline-none focus:border-accent focus:ring-1 focus:ring-accent',
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: ComponentProps<'label'>) {
  return (
    <label className={cx('mb-1.5 block text-sm font-medium', className)} {...props} />
  );
}

export function Field({
  label,
  help,
  children,
}: {
  label: string;
  help?: string;
  children: ReactNode;
}) {
  return (
    <div className="mb-4">
      <Label>{label}</Label>
      {children}
      {help ? <p className="mt-1 text-xs text-muted">{help}</p> : null}
    </div>
  );
}

/** Match % band: Strong (green) ≥75, Partial (gold) 50–74, Low (gray) below. */
export function scoreTone(score: number) {
  if (score >= 75) return 'bg-success/15 text-success';
  if (score >= 50) return 'bg-warning/15 text-warning-ink';
  return 'bg-muted/15 text-muted';
}

export function MatchBadge({ score }: { score: number }) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-sm font-bold tabular-nums',
        scoreTone(score),
      )}
      title="Match score"
    >
      {score}%
    </span>
  );
}

/**
 * The score at which a match is called "Strong" on a feed card.
 *
 * Exported because onboarding counts strong fits before any match row exists,
 * and it has to mean the same thing there as it does on the card the user
 * sees afterwards. Two numbers would let the panel promise a count the feed
 * then disagrees with.
 */
export const STRONG_SCORE = 75;
export const GOOD_SCORE = 60;

/** Match strength label + pill classes: Strong ≥75, Partial 50–74, Low below. */
export function scoreBand(score: number): { label: string; className: string } {
  // Three honest tiers. Median is ~40 and the max is 89, so most rows land in
  // Low — that is the true shape of the feed, not a bug. Never relabel upward.
  if (score >= STRONG_SCORE) return { label: 'Strong', className: 'bg-success/15 text-success' };
  if (score >= GOOD_SCORE) return { label: 'Good', className: 'bg-background text-muted border border-border' };
  return { label: 'Low', className: 'bg-warning/15 text-warning-ink' };
}

/**
 * Circular match indicator — a clay progress arc with the score in the center.
 * The signature Feed element.
 *
 * `band` puts the strength word inside the ring, under the score, replacing
 * the separate `scoreBand` pill. That is the job decision card's treatment:
 * the pill costs a line of vertical rhythm next to a ring that has empty space
 * in the middle of it. List rows keep the pill, where the ring is small enough
 * that a word inside it would be unreadable.
 */
export function MatchRing({
  score,
  size = 54,
  band = false,
}: {
  score: number;
  size?: number;
  band?: boolean;
}) {
  const stroke = band ? 6 : 5;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, score));
  const dash = (clamped / 100) * circ;
  const c = size / 2;
  const { label } = scoreBand(clamped);

  // The ring is the only place the score is stated, so it carries the whole
  // reading for a screen reader; the SVG and the text inside are decorative.
  const shared = band
    ? { role: 'img' as const, 'aria-label': `Match score ${clamped} of 100 — ${label.toLowerCase()}` }
    : { title: 'Match score' };

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} {...shared}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={c} cy={c} r={r} fill="none" stroke="var(--border)" strokeWidth={stroke} />
        <circle
          cx={c}
          cy={c}
          r={r}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circ}`}
          className="transition-[stroke-dasharray] duration-240 ease-[cubic-bezier(0.2,0.6,0.35,1)]"
        />
      </svg>
      <div
        className="absolute inset-0 flex flex-col items-center justify-center gap-px"
        aria-hidden={band ? true : undefined}
      >
        <span
          className={cx('font-bold leading-none tabular-nums', band ? 'text-[19px]' : 'text-sm')}
        >
          {clamped}
        </span>
        {band ? (
          <span
            className={cx(
              'text-[8.5px] font-bold uppercase leading-none tracking-[0.07em]',
              BAND_TEXT[label],
            )}
          >
            {label}
          </span>
        ) : (
          <span className="mt-0.5 text-[9px] leading-none text-muted">match</span>
        )}
      </div>
    </div>
  );
}

/** Band word colours for the in-ring label. */
const BAND_TEXT: Record<string, string> = {
  Strong: 'text-success',
  Partial: 'text-warning-ink',
  Low: 'text-muted',
};

export function Alert({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'error' | 'success';
  children: ReactNode;
}) {
  const tones = {
    info: 'border-border bg-surface text-muted',
    error: 'border-danger/30 bg-danger/10 text-danger',
    success: 'border-success/30 bg-success/10 text-success',
  };
  return (
    <div className={cx('rounded-xl border px-3 py-2 text-sm', tones[tone])}>
      {children}
    </div>
  );
}

export { cx };

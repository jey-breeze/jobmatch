'use client';

import { cx } from '@/components/ui';

/**
 * A small integer, adjusted by one.
 *
 * Years-by-field is the only place this is used and it decided the shape: the
 * values are 0 to about 40, changed by one or two at a time, and there are
 * several rows of them. A free number input for each meant a keyboard target
 * per row and no way to nudge; a select meant a forty-item dropdown per row.
 *
 * The decrement glyph is U+2212 MINUS SIGN, not a hyphen. At this size a
 * hyphen sits high and short next to a full-height plus and reads as a dash
 * rather than an operator.
 */
export function Stepper({
  value,
  onChange,
  min = 0,
  max = 60,
  unit = 'y',
  label,
}: {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  unit?: string;
  /** What is being counted, for the screen-reader labels on each button. */
  label: string;
}) {
  // 44px on touch, 30px from `sm` up. A 30px target is under every
  // recommended minimum for a finger, and this control is a column of them.
  const button =
    'grid h-11 w-11 sm:h-[30px] sm:w-[30px] shrink-0 place-items-center bg-background text-[15px] leading-none text-foreground transition ' +
    'hover:bg-accent-soft hover:text-accent-dark ' +
    'disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-background disabled:hover:text-foreground ' +
    'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent';

  return (
    <div className="flex shrink-0 items-stretch overflow-hidden rounded-lg border border-border-strong">
      <button
        type="button"
        aria-label={`decrease ${label}`}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        className={cx(button, 'border-r border-border-strong')}
      >
        <span aria-hidden="true">&#x2212;</span>
      </button>

      {/* The value is a live region: a stepper press moves focus nowhere, so
          without this a screen reader announces nothing at all. */}
      <span
        aria-live="polite"
        aria-atomic="true"
        className="grid w-12 sm:w-10 place-items-center bg-surface text-[13px] font-bold tabular-nums"
      >
        {value}
        <span className="sr-only"> {label}</span>
        <span aria-hidden="true" className="text-[11px] font-medium text-muted">
          {unit}
        </span>
      </span>

      <button
        type="button"
        aria-label={`increase ${label}`}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        className={cx(button, 'border-l border-border-strong')}
      >
        <span aria-hidden="true">+</span>
      </button>
    </div>
  );
}

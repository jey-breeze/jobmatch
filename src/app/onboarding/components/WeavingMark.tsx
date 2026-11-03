/**
 * The Weavio mark with strands that arrive one at a time.
 *
 * Screen 02 draws a strand per extracted row, so the mark finishes weaving
 * exactly as the résumé finishes being read — that's the whole conceit of the
 * screen, and it's why the handoff asks for no spinner and no percentage. The
 * progress indicator IS the logo assembling itself.
 *
 * Strand order alternates vertical, horizontal, vertical, horizontal so the
 * partial states read as a weave in progress rather than as half a grid.
 *
 * This is a separate component from `WeaveMark` rather than a prop on it: the
 * ink-screen palette is fixed (the handoff's --on-dark values, not the app's
 * theme-aware --mark-a/--mark-b tokens), and only this screen needs per-strand
 * state.
 */

const WOVEN = '#E7714B';
const WOVEN_ALT = '#F2B48C';
const PENDING = 'rgba(231,113,75,.35)';
const PENDING_ALT = 'rgba(242,180,140,.3)';

export function WeavingMark({ size = 132, strands }: { size?: number; strands: number }) {
  // Draw order: vertical-left, horizontal-top, vertical-right, horizontal-bottom.
  const on = (index: number) => strands > index;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={`${Math.min(strands, 4)} of 4 strands woven`}
    >
      <g transform="rotate(45 60 60)">
        <rect
          x="33" y="8" width="18" height="104" rx="9"
          fill={on(0) ? WOVEN : PENDING}
          className="transition-[fill] duration-[240ms] ease-out"
        />
        <rect
          x="8" y="33" width="104" height="18" rx="9"
          fill={on(1) ? WOVEN_ALT : PENDING_ALT}
          className="transition-[fill] duration-[240ms] ease-out"
        />
        <rect
          x="69" y="8" width="18" height="104" rx="9"
          fill={on(2) ? WOVEN : PENDING}
          className="transition-[fill] duration-[240ms] ease-out"
        />
        <rect
          x="8" y="69" width="104" height="18" rx="9"
          fill={on(3) ? WOVEN_ALT : PENDING_ALT}
          className="transition-[fill] duration-[240ms] ease-out"
        />
        {/* Over-under patches: only meaningful once both crossing strands are
            in, otherwise they read as floating squares. */}
        {on(2) && on(1) ? <rect x="69" y="33" width="18" height="18" rx="5" fill={WOVEN} /> : null}
        {on(0) && on(3) ? <rect x="33" y="69" width="18" height="18" rx="5" fill={WOVEN} /> : null}
      </g>
    </svg>
  );
}

/** "two of four strands woven" — the handoff spells the numeral out. */
const NUMERALS = ['no', 'one', 'two', 'three', 'four'] as const;

export function strandCaption(strands: number): string {
  const n = Math.max(0, Math.min(4, strands));
  return `${NUMERALS[n]} of four strands woven`;
}

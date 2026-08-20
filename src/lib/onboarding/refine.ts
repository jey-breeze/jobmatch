/**
 * Pure logic behind screen 06 (Refine).
 *
 * The distinction this file exists to protect: the salary TARGET ranks and can
 * never hide a job, while the hard FLOOR filters. They are two controls with
 * two visual weights and two very different consequences, and the receipt says
 * out loud which is doing what.
 */

export type UnlistedPay = 'flag' | 'lower' | 'hide';

export interface RefineState {
  /** Ranking target, in thousands. Never filters. */
  target: number;
  floorOn: boolean;
  /** Hard floor, in thousands. Filters, but only when floorOn. */
  floor: number;
  unlisted: UnlistedPay;
  dealbreakers: string[];
}

export const SLIDER_MIN = 100;
export const SLIDER_MAX = 260;
export const SLIDER_STEP = 5;

export const DEFAULT_REFINE: RefineState = {
  target: 165,
  floorOn: false,
  floor: 130,
  unlisted: 'flag',
  dealbreakers: [],
};

/**
 * The plain-English receipt. The handoff requires it stay, and it is the only
 * place the user can read back exactly what the two salary controls are doing
 * — which matters because one of them hides jobs and the other never does.
 */
export function receiptLine(state: RefineState): string {
  const ranking = `Ranking by title fit, then comp vs. your $${state.target}k target`;
  const lowered = state.unlisted === 'lower' ? ', with unlisted-pay roles pushed down' : '';
  const hiding = state.floorOn
    ? `Hiding anything under $${state.floor}k.`
    : state.unlisted === 'hide'
      ? 'Hiding roles that post no pay.'
      : 'Nothing hidden.';

  return `${ranking}${lowered}. ${hiding}`;
}

/**
 * The line under the count tiles. Thresholds are the handoff's; the wording is
 * deliberately not alarming at the low end — a target almost nothing clears is
 * a fine thing to want, and the roles with no posted number may well clear it.
 */
export function targetNote(atTarget: number): string {
  if (atTarget >= 20) return 'Comfortable — plenty of your list clears this.';
  if (atTarget >= 6) {
    return 'Tight, but real. These go to the top; strong near-misses still show.';
  }
  return "Almost nothing in your list posts this. We'll still rank by it — the roles with no number are worth a look.";
}

/** Panel health line. */
export function healthLine(total: number): string {
  if (total > 120) return 'Broad — keep narrowing';
  if (total > 30) return 'A focused, healthy list';
  return 'Very tight — consider loosening a deal-breaker';
}

/** Progress fill: full at 240 matches, per the handoff's total/2.4. */
export function barPercent(total: number): number {
  return Math.min(100, Math.round(total / 2.4));
}

/**
 * Clamps a hand-typed floor. The number input is native and therefore
 * type-able, so min/max on the element is a hint, not a guarantee.
 */
export function clampFloor(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(400, Math.round(value)));
}

/** "more than 6 in 10", from the real share of the index that posts no pay. */
export function unlistedShareLabel(unlisted: number, total: number): string | null {
  if (total <= 0) return null;
  const inTen = Math.round((10 * unlisted) / total);
  if (inTen <= 0) return null;
  if (inTen >= 10) return 'Nearly all of the index.';
  return `About ${inTen} in 10 of the index. Your call.`;
}

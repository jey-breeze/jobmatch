/**
 * Entitlement limits are configuration, not policy scattered across call sites.
 * A plan is a set of keys, each with a numeric limit; a future paid tier (the
 * Sept 9 tier doc's "Structure B") is a new plan key in this file, never a
 * rewrite of it. The interview coach is the first consumer.
 *
 * Everything here is pure and unit-tested. The claim and status helpers that
 * touch the database live in claim.ts and status.ts.
 */

import { localDate } from '@/lib/timezone';

export const ENTITLEMENT_KEYS = ['coach_sessions', 'coach_drill', 'tailored_pairs'] as const;
export type EntitlementKey = (typeof ENTITLEMENT_KEYS)[number];

export type EntitlementPeriod = 'month' | 'lifetime';

export interface EntitlementLimit {
  period: EntitlementPeriod;
  /** Infinity means unmetered: the claim path grants freely and never calls the RPC. */
  limit: number;
}

/**
 * The plans. One for the beta, where everyone gets a generous but visible cap.
 * A paid tier adds a sibling key here with its own limits.
 */
export const ENTITLEMENTS: Record<string, Record<EntitlementKey, EntitlementLimit>> = {
  beta: {
    coach_sessions: { period: 'month', limit: 20 },
    coach_drill: { period: 'lifetime', limit: 1 },
    tailored_pairs: { period: 'lifetime', limit: Infinity },
  },
};

/** Every account is on the beta plan for now. */
export const ACTIVE_PLAN = 'beta';

export function limitFor(key: EntitlementKey): EntitlementLimit {
  return ENTITLEMENTS[ACTIVE_PLAN][key];
}

/**
 * The period bucket for `now` in the user's timezone: 'YYYY-MM' for a monthly
 * limit, so the reset lands on the user's month boundary rather than UTC's, and
 * 'lifetime' otherwise. Pure — the caller resolves the timezone and passes it.
 */
export function periodKey(period: EntitlementPeriod, now: Date, timeZone: string): string {
  if (period === 'month') return localDate(now, timeZone).slice(0, 7);
  return 'lifetime';
}

/** Remaining allowance. Infinity stays Infinity; a finite limit never goes below 0. */
export function remaining(limit: number, used: number): number {
  return limit === Infinity ? Infinity : Math.max(0, limit - used);
}

/**
 * When the allowance next resets, as YYYY-MM-DD: the first day of the month
 * after `periodKeyValue` for a monthly limit, null for a lifetime limit.
 */
export function resetsOn(period: EntitlementPeriod, periodKeyValue: string): string | null {
  if (period !== 'month') return null;
  const [year, month] = periodKeyValue.split('-').map(Number);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
}

/**
 * Entitlement limits are configuration, not policy scattered across call sites.
 * A plan is a set of keys, each with a numeric limit; a paid tier is a plan
 * key in this file, never a rewrite of it. The interview coach was the first
 * consumer; extension tailoring (Pro and lifetime) the second.
 *
 * Everything here is pure and unit-tested. The claim and status helpers that
 * touch the database live in claim.ts and status.ts.
 */

import { localDate } from '@/lib/timezone';

export const ENTITLEMENT_KEYS = ['coach_sessions', 'coach_drill', 'tailored_pairs', 'extension_tailor'] as const;
export type EntitlementKey = (typeof ENTITLEMENT_KEYS)[number];

export type EntitlementPeriod = 'month' | 'lifetime';

export interface EntitlementLimit {
  period: EntitlementPeriod;
  /**
   * Infinity means unmetered: the claim path grants freely and never calls the
   * RPC. Zero means the plan doesn't include the feature at all (`allows`).
   */
  limit: number;
}

/**
 * The plans. A user's plan comes from `user_plans` (plan.ts); no row is beta.
 * Beta is the plan everyone started on, with a generous but visible cap, and
 * its numbers must not change underneath existing accounts.
 */
export const PLANS = ['beta', 'pro', 'lifetime'] as const;
export type Plan = (typeof PLANS)[number];

export const DEFAULT_PLAN: Plan = 'beta';

export function isPlan(value: unknown): value is Plan {
  return typeof value === 'string' && (PLANS as readonly string[]).includes(value);
}

/**
 * Pro and lifetime get everything beta has plus tailoring from the browser
 * extension. Extension tailoring is unmetered here; the per-user daily LLM
 * ceiling (llmBudget) is still the spend backstop on every call.
 */
const PAID: Record<EntitlementKey, EntitlementLimit> = {
  coach_sessions: { period: 'month', limit: 20 },
  coach_drill: { period: 'lifetime', limit: 1 },
  tailored_pairs: { period: 'lifetime', limit: Infinity },
  extension_tailor: { period: 'month', limit: Infinity },
};

export const ENTITLEMENTS: Record<Plan, Record<EntitlementKey, EntitlementLimit>> = {
  beta: {
    coach_sessions: { period: 'month', limit: 20 },
    coach_drill: { period: 'lifetime', limit: 1 },
    tailored_pairs: { period: 'lifetime', limit: Infinity },
    extension_tailor: { period: 'month', limit: 0 },
  },
  pro: PAID,
  lifetime: PAID,
};

export function limitFor(key: EntitlementKey, plan: Plan = DEFAULT_PLAN): EntitlementLimit {
  return ENTITLEMENTS[plan][key];
}

/** Whether a plan includes a feature at all (a zero limit means it doesn't). */
export function allows(plan: Plan, key: EntitlementKey): boolean {
  return limitFor(key, plan).limit > 0;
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

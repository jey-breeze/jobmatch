import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/db';
import { allows, DEFAULT_PLAN, ENTITLEMENTS, isPlan, limitFor, PLANS } from '../limits';
import { planForUser } from '../plan';

describe('plans', () => {
  it('keeps beta exactly as it was, and excludes extension tailoring', () => {
    expect(DEFAULT_PLAN).toBe('beta');
    expect(ENTITLEMENTS.beta).toEqual({
      coach_sessions: { period: 'month', limit: 20 },
      coach_drill: { period: 'lifetime', limit: 1 },
      tailored_pairs: { period: 'lifetime', limit: Infinity },
      extension_tailor: { period: 'month', limit: 0 },
    });
    expect(allows('beta', 'extension_tailor')).toBe(false);
  });

  it('gives pro and lifetime everything beta has, plus extension tailoring', () => {
    for (const plan of ['pro', 'lifetime'] as const) {
      expect(allows(plan, 'extension_tailor')).toBe(true);
      expect(limitFor('extension_tailor', plan).limit).toBe(Infinity);
      for (const key of ['coach_sessions', 'coach_drill', 'tailored_pairs'] as const) {
        expect(limitFor(key, plan).limit).toBeGreaterThanOrEqual(limitFor(key, 'beta').limit);
      }
    }
  });

  it('recognises only known plans', () => {
    expect(PLANS.every(isPlan)).toBe(true);
    expect(isPlan('enterprise')).toBe(false);
    expect(isPlan(null)).toBe(false);
  });
});

function clientReturning(result: { data: unknown; error: { message: string } | null }) {
  const maybeSingle = vi.fn(async () => result);
  return {
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }),
  } as unknown as SupabaseClient<Database>;
}

describe('planForUser', () => {
  it("reads the user's granted plan", async () => {
    expect(await planForUser(clientReturning({ data: { plan: 'pro' }, error: null }), 'u1')).toBe('pro');
  });

  it('treats no row, an unknown plan, or a failed read as beta', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await planForUser(clientReturning({ data: null, error: null }), 'u1')).toBe('beta');
    expect(await planForUser(clientReturning({ data: { plan: 'enterprise' }, error: null }), 'u1')).toBe('beta');
    expect(await planForUser(clientReturning({ data: null, error: { message: 'boom' } }), 'u1')).toBe('beta');
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});

import { describe, expect, it } from 'vitest';
import { companyLabel, dreamFirst, newAtDreamCompanies, requestedCompanyName } from '../dream-companies';

const job = (id: string, score: number, company_id: string | null, extra: Partial<{ status: 'pending' | 'save' | 'deny' | 'applied'; first_seen_at: string }> = {}) => ({
  id,
  score,
  company_id,
  status: extra.status ?? ('pending' as const),
  first_seen_at: extra.first_seen_at ?? '2026-11-28T12:00:00Z',
});

describe('dreamFirst', () => {
  const dream = new Set(['hinge']);

  it('moves dream company jobs at or above the floor to the top, keeping each group in order', () => {
    const items = [job('a', 92, 'acme'), job('b', 80, 'hinge'), job('c', 75, 'acme'), job('d', 50, 'hinge')];
    expect(dreamFirst(items, dream).map((i) => i.id)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('leaves a dream company job below the floor where its score puts it', () => {
    const items = [job('a', 92, 'acme'), job('b', 49, 'hinge'), job('c', 30, 'acme')];
    expect(dreamFirst(items, dream).map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });

  it('never changes a score, and does nothing without dream companies or a company id', () => {
    const items = [job('a', 70, null), job('b', 90, 'hinge')];
    expect(dreamFirst(items, new Set()).map((i) => i.id)).toEqual(['a', 'b']);
    expect(dreamFirst(items, dream).map((i) => i.score)).toEqual([90, 70]);
  });
});

describe('newAtDreamCompanies', () => {
  const dream = new Set(['hinge']);
  const now = Date.parse('2026-11-29T12:00:00Z');

  it('keeps undecided dream company jobs from the last week that clear the floor, newest first', () => {
    const items = [
      job('old', 80, 'hinge', { first_seen_at: '2026-11-20T12:00:00Z' }),
      job('new', 80, 'hinge', { first_seen_at: '2026-11-29T09:00:00Z' }),
      job('newer-but-weak', 40, 'hinge', { first_seen_at: '2026-11-29T10:00:00Z' }),
      job('saved', 80, 'hinge', { status: 'save' }),
      job('other', 95, 'acme'),
      job('mid', 60, 'hinge', { first_seen_at: '2026-11-27T09:00:00Z' }),
    ];
    expect(newAtDreamCompanies(items, dream, now).map((i) => i.id)).toEqual(['new', 'mid']);
  });
});

describe('companyLabel', () => {
  it('turns a board slug into a name', () => {
    expect(companyLabel('hinge-health')).toBe('Hinge Health');
    expect(companyLabel('consumeredge')).toBe('Consumeredge');
    expect(companyLabel('twenty_one.labs')).toBe('Twenty One Labs');
    expect(companyLabel('3m')).toBe('3m');
  });

  it('leaves real names alone', () => {
    expect(companyLabel('ConsumerEdge')).toBe('ConsumerEdge');
    expect(companyLabel('Hinge Health')).toBe('Hinge Health');
    expect(companyLabel('  Stripe ')).toBe('Stripe');
  });
});

describe('requestedCompanyName', () => {
  it('tidies spacing and checks the length', () => {
    expect(requestedCompanyName('  Acme   Robotics ')).toBe('Acme Robotics');
    expect(requestedCompanyName('A')).toBeNull();
    expect(requestedCompanyName('x'.repeat(81))).toBeNull();
  });
});

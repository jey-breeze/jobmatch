import { describe, expect, it } from 'vitest';
import {
  PREVIEW_ROWS,
  STREAK_DAYS,
  lifecycleFor,
  showToolkit,
  TOOLKIT_DAYS,
  moreLine,
  queueCopy,
  sortNeedsYou,
  streakBars,
  streakLabel,
  type NeedsYouItem,
} from '../home-data';

const item = (over: Partial<NeedsYouItem>): NeedsYouItem => ({
  id: 'i',
  kind: 'follow_up',
  title: 'Follow up with 6sense',
  detail: 'Senior Customer Success Manager · applied, no reply',
  ageDays: 3,
  overdue: false,
  href: '/tracker',
  actionLabel: 'Open',
  ...over,
});

describe('sortNeedsYou', () => {
  it('puts overdue first regardless of age', () => {
    const sorted = sortNeedsYou([
      item({ id: 'old', ageDays: 30 }),
      item({ id: 'due', ageDays: 1, overdue: true }),
    ]);
    expect(sorted.map((i) => i.id)).toEqual(['due', 'old']);
  });

  it('sorts oldest first within a group', () => {
    const sorted = sortNeedsYou([
      item({ id: 'a', ageDays: 2 }),
      item({ id: 'b', ageDays: 16 }),
      item({ id: 'c', ageDays: 9 }),
    ]);
    expect(sorted.map((i) => i.id)).toEqual(['b', 'c', 'a']);
  });

  it('keeps source order on a tie, so the list does not reshuffle', () => {
    const sorted = sortNeedsYou([
      item({ id: 'first', ageDays: 5 }),
      item({ id: 'second', ageDays: 5 }),
      item({ id: 'third', ageDays: 5 }),
    ]);
    expect(sorted.map((i) => i.id)).toEqual(['first', 'second', 'third']);
  });

  // The list is one uniform surface; where an item came from must not affect
  // where it lands.
  it('interleaves sources rather than grouping them', () => {
    const sorted = sortNeedsYou([
      item({ id: 'contact', kind: 'contact', ageDays: 2 }),
      item({ id: 'apply', kind: 'follow_up', ageDays: 11 }),
      item({ id: 'closed', kind: 'closed', ageDays: 6 }),
    ]);
    expect(sorted.map((i) => i.id)).toEqual(['apply', 'closed', 'contact']);
  });
});

describe('lifecycleFor', () => {
  it('is day one only when the user has done nothing at all', () => {
    expect(lifecycleFor(0, 0)).toBe('day_one');
    expect(lifecycleFor(1, 0)).toBe('active');
    expect(lifecycleFor(0, 1)).toBe('active');
  });
});

describe('queueCopy', () => {
  it('welcomes on day one without mentioning scores', () => {
    const copy = queueCopy('day_one', 12, 89, 0);
    expect(copy.headline).toBe('Your first 12 roles');
    expect(copy.body).not.toMatch(/\d\d/);
  });

  it('puts the count and top score in one line once the user is active', () => {
    const copy = queueCopy('active', 12, 74, 61);
    expect(copy.headline).toBe('12 roles, your best match is 74%');
    expect(copy.body).toBeNull();
  });

  it('says "role" for a queue of one', () => {
    expect(queueCopy('active', 1, 74, 61).headline).toBe('1 role, your best match is 74%');
  });

  it('keeps the top score in the headline when scores thin out', () => {
    expect(queueCopy('active', 12, 63, 340).headline).toBe('12 roles, your best match is 63%');
  });

  it('uses no em-dashes in any copy', () => {
    for (const copy of [
      queueCopy('day_one', 12, 89, 0),
      queueCopy('active', 12, 89, 100),
      queueCopy('active', 12, 63, 340),
      queueCopy('active', 0, null, 5),
    ]) {
      expect(`${copy.headline} ${copy.body ?? ''}`).not.toContain('—');
    }
  });

  // The scores really do decline; the copy has to age with them or it becomes
  // visibly wrong.
  it('admits the decline and suggests widening once scores thin out', () => {
    const copy = queueCopy('active', 12, 63, 340);
    expect(copy.body).toContain('getting rarer');
    expect(copy.body).toContain('340');
    expect(copy.body).toMatch(/widening/);
  });

  // The locked rule forbids LABELLING a score — "89 — Strong". It does not
  // forbid the word in prose: the handoff's own copy says "the strong ones are
  // getting rarer", which describes the population, not a grade.
  it('never labels a score strong, excellent or great', () => {
    const label = /\d+\s*[—·:-]?\s*(strong|excellent|great)\b|\b(strong|excellent|great)\s*[—·:-]?\s*\d+/i;
    for (const score of [89, 74, 63, 41, 12]) {
      const { headline, body } = queueCopy('active', 12, score, 100);
      expect(`${headline} ${body}`).not.toMatch(label);
    }
  });

  it('never uses excellent or great at all', () => {
    for (const score of [89, 63]) {
      const { headline, body } = queueCopy('active', 12, score, 100);
      expect(`${headline} ${body}`).not.toMatch(/excellent|great/i);
    }
  });

  it('copes with an empty queue', () => {
    expect(queueCopy('active', 0, null, 5).body).not.toContain('null');
  });
});

describe('moreLine', () => {
  it('counts only the rows the preview hides', () => {
    expect(moreLine(12, 71)).toBe(`+ ${12 - PREVIEW_ROWS} more, down to 71`);
  });

  it('says nothing when everything is already on screen', () => {
    expect(moreLine(PREVIEW_ROWS, 71)).toBeNull();
    expect(moreLine(2, 71)).toBeNull();
  });

  // The pending pile is a warehouse, not a goal — it must never reach the page.
  it('reports the queue, never the size of the backlog', () => {
    expect(moreLine(12, 71)).not.toContain('1613');
  });
});

describe('streakBars', () => {
  const today = '2026-08-22';

  it('runs oldest to newest and ends on today', () => {
    const bars = streakBars(new Set([today]), today);
    expect(bars).toHaveLength(STREAK_DAYS);
    expect(bars[STREAK_DAYS - 1]).toBe(true);
    expect(bars[0]).toBe(false);
  });

  it('fills only the days that were worked', () => {
    const bars = streakBars(new Set(['2026-08-22', '2026-08-21', '2026-08-18']), today);
    expect(bars.filter(Boolean)).toHaveLength(3);
    expect(streakLabel(bars)).toBe('3 of the last 7 days');
  });

  it('ignores activity outside the window', () => {
    expect(streakBars(new Set(['2026-07-01']), today).filter(Boolean)).toHaveLength(0);
  });

  it('crosses a month boundary correctly', () => {
    const bars = streakBars(new Set(['2026-08-30', '2026-09-01']), '2026-09-02');
    expect(bars.filter(Boolean)).toHaveLength(2);
  });
});

describe('showToolkit', () => {
  it('always shows on day one, even with no onboarding date', () => {
    expect(showToolkit('day_one', null)).toBe(true);
  });

  it('stays for the first week after onboarding, past the first save', () => {
    expect(showToolkit('active', 0)).toBe(true);
    expect(showToolkit('active', TOOLKIT_DAYS - 1)).toBe(true);
  });

  it('goes away after that', () => {
    expect(showToolkit('active', TOOLKIT_DAYS)).toBe(false);
    expect(showToolkit('active', null)).toBe(false);
  });
});

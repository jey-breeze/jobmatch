import { describe, expect, it } from 'vitest';
import type { FeedItem } from '@/lib/types';
import { DEFAULT_FEED_QUERY, type FeedQuery } from '../query';
import { applyFilters, facetCounts, itemPassesFilter, removableFilters } from '../filters';

function item(over: Partial<FeedItem>): FeedItem {
  return {
    job_id: 'j', title: 'Engineer', company: 'Acme', location: 'Remote',
    remote_mode: 'remote', salary_min: null, salary_max: null, salary_currency: 'USD',
    salary_period: 'year', description: null, url: 'u', source_type: 'greenhouse',
    source_name: null, posted_at: null, first_seen_at: '2026-01-01', score: 50,
    reasoning: null, signals: null as never, scored_by: 'heuristic', scored_at: '2026-01-01',
    status: 'pending', ...over,
  };
}
const q = (over: Partial<FeedQuery>): FeedQuery => ({ ...DEFAULT_FEED_QUERY, ...over });

describe('itemPassesFilter', () => {
  it('pay: posted only needs a salary on either bound', () => {
    expect(itemPassesFilter(item({ salary_min: 90000 }), 'pay', 'posted')).toBe(true);
    expect(itemPassesFilter(item({ salary_max: 90000 }), 'pay', 'posted')).toBe(true);
    expect(itemPassesFilter(item({}), 'pay', 'posted')).toBe(false);
  });
  it('pay: a threshold reads the top of the range', () => {
    expect(itemPassesFilter(item({ salary_min: 90000, salary_max: 120000 }), 'pay', '100000')).toBe(true);
    expect(itemPassesFilter(item({ salary_min: 90000 }), 'pay', '100000')).toBe(false);
    // No pay posted never clears a threshold.
    expect(itemPassesFilter(item({}), 'pay', '100000')).toBe(false);
  });
  it('remote matches the mode exactly', () => {
    expect(itemPassesFilter(item({ remote_mode: 'hybrid' }), 'remote', 'hybrid')).toBe(true);
    expect(itemPassesFilter(item({ remote_mode: 'remote' }), 'remote', 'hybrid')).toBe(false);
  });
  it('score is a floor', () => {
    expect(itemPassesFilter(item({ score: 72 }), 'score', '70')).toBe(true);
    expect(itemPassesFilter(item({ score: 68 }), 'score', '70')).toBe(false);
  });
  it('an empty value never filters', () => {
    expect(itemPassesFilter(item({}), 'pay', '')).toBe(true);
  });
});

describe('applyFilters', () => {
  const items = [
    item({ job_id: 'a', score: 80, remote_mode: 'remote', salary_min: 210000, salary_max: 210000 }),
    item({ job_id: 'b', score: 65, remote_mode: 'onsite' }),
    item({ job_id: 'c', score: 40, remote_mode: 'remote', salary_min: 90000, salary_max: 90000 }),
  ];
  it('applies every active filter', () => {
    expect(applyFilters(items, q({ remote: 'remote', minScore: 70 })).map((i) => i.job_id)).toEqual(['a']);
  });
  it('skips the excepted filter (for facet counts)', () => {
    // Skipping score, remote:remote leaves a and c.
    expect(applyFilters(items, q({ remote: 'remote', minScore: 70 }), 'score').map((i) => i.job_id))
      .toEqual(['a', 'c']);
  });
});

describe('facetCounts', () => {
  const items = [
    item({ score: 80, remote_mode: 'remote' }),
    item({ score: 65, remote_mode: 'remote' }),
    item({ score: 40, remote_mode: 'onsite' }),
  ];
  it("counts each option against the OTHER filters, not itself", () => {
    // Remote already set to remote; the score facet counts within remote rows.
    const f = facetCounts(items, q({ remote: 'remote' }));
    expect(f.score['']).toBe(2); // two remote rows
    expect(f.score['70']).toBe(1); // one remote row >= 70
    // The remote facet ignores its own current value, so Any counts all three.
    expect(f.remote['']).toBe(3);
    expect(f.remote['onsite']).toBe(1);
  });
});

describe('removableFilters', () => {
  const items = [item({ score: 80, remote_mode: 'onsite' }), item({ score: 50, remote_mode: 'remote' })];
  it('reports what each active filter, removed, would restore, most first', () => {
    const r = removableFilters(items, q({ remote: 'remote', minScore: 70 }));
    // remote:remote + 70 => zero. Removing remote => 1 (the 80/onsite). Removing 70 => 1 (the 50/remote).
    expect(r.map((x) => x.key).sort()).toEqual(['remote', 'score']);
    expect(r.every((x) => x.restored === 1)).toBe(true);
  });
  it('lists nothing when no filter is set', () => {
    expect(removableFilters(items, q({}))).toEqual([]);
  });
});

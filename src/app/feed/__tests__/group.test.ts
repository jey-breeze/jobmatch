import { describe, expect, it } from 'vitest';
import { groupFeedItems, roleKey } from '../group';
import type { FeedItem } from '@/lib/types';

function item(overrides: Partial<FeedItem>): FeedItem {
  return {
    job_id: Math.random().toString(36).slice(2),
    title: 'Staff Product Engineer',
    company: 'LawnStarter',
    location: 'Brazil',
    remote_mode: 'remote',
    salary_min: 80_000,
    salary_max: 100_000,
    salary_currency: 'USD',
    salary_period: 'year',
    description: null,
    url: 'https://example.com',
    source_type: 'remotive',
    source_name: 'Remotive',
    posted_at: null,
    first_seen_at: new Date().toISOString(),
    score: 78,
    reasoning: null,
    signals: {
      features: {
        title_match: 0, seniority_match: 0, experience_match: 0, education_match: 0, industry_match: 0, location_match: 0,
        remote_match: 0, salary_match: 0, company_size_match: 0, skills_match: 0, requirements_match: 0, recency: 0,
      },
      explanations: [],
      dealbreakers_hit: [],
      learned_blend: 0,
      heuristic_score: 0,
    },
    scored_by: 'heuristic',
    scored_at: new Date().toISOString(),
    status: 'pending',
    ...overrides,
  };
}

describe('roleKey', () => {
  it('strips a trailing city qualifier in parentheses', () => {
    expect(roleKey({ company: 'LawnStarter', title: 'Staff Product Engineer (Campinas)' })).toBe(
      roleKey({ company: 'LawnStarter', title: 'Staff Product Engineer (Montevideo)' }),
    );
  });

  it('strips a trailing dash qualifier', () => {
    expect(roleKey({ company: 'Acme', title: 'Backend Engineer - Remote, US' })).toBe(
      roleKey({ company: 'Acme', title: 'Backend Engineer - Berlin' }),
    );
  });

  it('keeps genuinely different roles apart', () => {
    expect(roleKey({ company: 'LawnStarter', title: 'Staff Product Engineer (Campinas)' })).not.toBe(
      roleKey({ company: 'LawnStarter', title: 'Staff Software Engineer, Product (Campinas)' }),
    );
  });

  it('keeps the same role at different companies apart', () => {
    expect(roleKey({ company: 'Acme', title: 'Backend Engineer' })).not.toBe(
      roleKey({ company: 'Globex', title: 'Backend Engineer' }),
    );
  });

  it('does not collapse a title that is only a qualifier', () => {
    expect(roleKey({ company: 'Acme', title: '(Remote)' })).toBe('acme|remote');
  });
});

describe('groupFeedItems', () => {
  it('collapses the same role across cities into one card', () => {
    const groups = groupFeedItems([
      item({ title: 'Staff Product Engineer (Campinas)', location: 'Brazil', score: 78 }),
      item({ title: 'Staff Product Engineer (Montevideo)', location: 'Uruguay', score: 78 }),
      item({ title: 'Staff Product Engineer (Mexico City)', location: 'Mexico', score: 77 }),
      item({ title: 'Senior Backend Engineer', company: 'Ramp', location: 'NY', score: 74 }),
    ]);

    expect(groups).toHaveLength(2);
    expect(groups[0].variantCount).toBe(3);
    expect(groups[0].variantLocations).toEqual(['Uruguay', 'Mexico']);
    expect(groups[0].variantJobIds).toHaveLength(2);
    expect(groups[1].variantCount).toBe(1);
  });

  it('keeps the first (highest-scoring) listing as the representative', () => {
    const groups = groupFeedItems([
      item({ title: 'Staff Product Engineer (A)', score: 90, location: 'A' }),
      item({ title: 'Staff Product Engineer (B)', score: 50, location: 'B' }),
    ]);
    expect(groups[0].score).toBe(90);
    expect(groups[0].location).toBe('A');
  });

  it('leaves a list with no duplicates untouched', () => {
    const items = [
      item({ title: 'Backend Engineer', company: 'A' }),
      item({ title: 'Frontend Engineer', company: 'B' }),
    ];
    const groups = groupFeedItems(items);
    expect(groups).toHaveLength(2);
    expect(groups.every((g) => g.variantCount === 1)).toBe(true);
  });

  it('handles an empty list', () => {
    expect(groupFeedItems([])).toEqual([]);
  });
});

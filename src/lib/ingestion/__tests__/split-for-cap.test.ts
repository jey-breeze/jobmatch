import { describe, expect, it } from 'vitest';
import type { IngestedJob } from '@/lib/types';
import { splitForCap } from '../runner';

const job = (title: string, posted_at: string | null): IngestedJob => ({
  source_type: 'greenhouse',
  source_name: 'Greenhouse: acme',
  external_id: title,
  title,
  company: 'Acme',
  location: null,
  remote_mode: null,
  salary_min: null,
  salary_max: null,
  salary_currency: null,
  description: null,
  url: `https://example.com/${title}`,
  posted_at,
});

describe('splitForCap', () => {
  it('inserts everything when the source is within the cap', () => {
    const jobs = [job('a', null), job('b', '2026-09-01T00:00:00Z')];
    expect(splitForCap(jobs, 5)).toEqual({ insert: jobs, touch: [] });
  });

  it('inserts the newest up to the cap and only refreshes the rest', () => {
    const jobs = [
      job('old', '2026-06-01T00:00:00Z'),
      job('undated', null),
      job('newest', '2026-09-20T00:00:00Z'),
      job('mid', '2026-08-01T00:00:00Z'),
    ];
    const { insert, touch } = splitForCap(jobs, 2);
    expect(insert.map((j) => j.title)).toEqual(['newest', 'mid']);
    expect(touch.map((j) => j.title)).toEqual(['old', 'undated']);
  });
});

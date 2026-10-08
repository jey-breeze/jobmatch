import { describe, expect, it } from 'vitest';
import type { StudioPickerJob } from '@/lib/types';
import { matchesSearch, orderBySaveTime, orderInterviews, withSelected } from '../picker-order';

const job = (jobId: string, title = `Title ${jobId}`, company = `Co ${jobId}`, applicationId: string | null = null): StudioPickerJob => ({
  jobId,
  title,
  company,
  applicationId,
});

describe('orderBySaveTime', () => {
  it('puts the most recently saved first', () => {
    const savedAt = new Map([
      ['a', '2026-10-01T10:00:00Z'],
      ['b', '2026-10-03T10:00:00Z'],
      ['c', '2026-10-02T10:00:00Z'],
    ]);
    expect(orderBySaveTime([job('a'), job('b'), job('c')], savedAt).map((j) => j.jobId)).toEqual(['b', 'c', 'a']);
  });

  it('puts jobs with no save time last, in their original order', () => {
    const savedAt = new Map([['b', '2026-10-01T10:00:00Z']]);
    expect(orderBySaveTime([job('x'), job('b'), job('y')], savedAt).map((j) => j.jobId)).toEqual(['b', 'x', 'y']);
  });
});

describe('orderInterviews', () => {
  const app = (id: string, nextActionDate: string | null, updatedAt: string) => ({ id, nextActionDate, updatedAt });

  it('leads with the soonest next step and puts undated ones last, newest first', () => {
    const ordered = orderInterviews([
      app('undated-old', null, '2026-09-01T00:00:00Z'),
      app('later', '2026-10-20', '2026-09-01T00:00:00Z'),
      app('undated-new', null, '2026-10-05T00:00:00Z'),
      app('soon', '2026-10-10', '2026-09-01T00:00:00Z'),
    ]);
    expect(ordered.map((a) => a.id)).toEqual(['soon', 'later', 'undated-new', 'undated-old']);
  });
});

describe('withSelected', () => {
  it('keeps the list as is when the chosen job is in it', () => {
    const jobs = [job('a'), job('b')];
    expect(withSelected(jobs, job('b')).map((j) => j.jobId)).toEqual(['a', 'b']);
  });

  it('puts a chosen job that is not in the list first', () => {
    expect(withSelected([job('a')], job('z')).map((j) => j.jobId)).toEqual(['z', 'a']);
  });

  it('matches on the application when the chosen one names it', () => {
    const jobs = [job('a', 'T', 'C', 'app-1')];
    expect(withSelected(jobs, job('a', 'T', 'C', 'app-2'))).toHaveLength(2);
    expect(withSelected(jobs, job('a', 'T', 'C', null))).toHaveLength(1);
  });

  it('returns the list unchanged with nothing chosen', () => {
    expect(withSelected([job('a')], null).map((j) => j.jobId)).toEqual(['a']);
  });
});

describe('matchesSearch', () => {
  const j = job('a', 'Customer Success Manager', 'Datadog');

  it('matches title or company, ignoring case and spaces around the search', () => {
    expect(matchesSearch(j, 'success')).toBe(true);
    expect(matchesSearch(j, '  DATADOG ')).toBe(true);
    expect(matchesSearch(j, 'stripe')).toBe(false);
  });

  it('keeps everything for an empty search', () => {
    expect(matchesSearch(j, '   ')).toBe(true);
  });
});

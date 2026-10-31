import { describe, expect, it } from 'vitest';
import type { PendingApply } from '@/lib/types';
import {
  MAX_PENDING_APPLIES,
  PENDING_APPLY_TTL_MS,
  addPending,
  livePending,
  parsePending,
  pendingApplyKey,
  removePending,
} from '../apply-check';

const job = (jobId: string, openedAt = 1000): PendingApply => ({ jobId, title: `Title ${jobId}`, company: 'Acme', openedAt });

describe('addPending', () => {
  it('puts the newest first, so the latest posting is asked about first', () => {
    expect(addPending([job('a')], job('b')).map((j) => j.jobId)).toEqual(['b', 'a']);
  });

  it('keeps one entry per job, moved up with its new time', () => {
    const list = addPending([job('a', 1), job('b', 2)], job('b', 3));
    expect(list.map((j) => [j.jobId, j.openedAt])).toEqual([['b', 3], ['a', 1]]);
  });

  it('drops the oldest past the limit', () => {
    let list: PendingApply[] = [];
    for (let i = 0; i < MAX_PENDING_APPLIES + 5; i++) list = addPending(list, job(`job-${i}`));
    expect(list).toHaveLength(MAX_PENDING_APPLIES);
    expect(list[0].jobId).toBe(`job-${MAX_PENDING_APPLIES + 4}`);
    expect(list.some((j) => j.jobId === 'job-0')).toBe(false);
  });
});

describe('removePending', () => {
  it('removes only that job', () => {
    expect(removePending([job('a'), job('b')], 'a').map((j) => j.jobId)).toEqual(['b']);
  });
});

describe('livePending', () => {
  it('drops postings nobody answered for within the window', () => {
    const now = 10 * PENDING_APPLY_TTL_MS;
    const list = [job('fresh', now - 1000), job('edge', now - PENDING_APPLY_TTL_MS), job('old', now - 2 * PENDING_APPLY_TTL_MS)];
    expect(livePending(list, now).map((j) => j.jobId)).toEqual(['fresh']);
  });
});

describe('parsePending', () => {
  it('reads back what was stored', () => {
    expect(parsePending(JSON.stringify([job('a')]))).toEqual([job('a')]);
  });

  it('treats nothing or corrupted storage as an empty list', () => {
    expect(parsePending(null)).toEqual([]);
    expect(parsePending('not json')).toEqual([]);
    expect(parsePending('{"jobId":"a"}')).toEqual([]);
  });

  it('skips malformed entries and keeps the good ones', () => {
    expect(parsePending(JSON.stringify([job('a'), { jobId: 'b' }, null]))).toEqual([job('a')]);
  });
});

describe('pendingApplyKey', () => {
  it('keeps two accounts on one browser apart', () => {
    expect(pendingApplyKey('user-1')).not.toBe(pendingApplyKey('user-2'));
  });
});

import { describe, expect, it } from 'vitest';
import { dismissedMessage, roleJobIds, toDismissedRole, withoutDismissed } from '../dismiss';

describe('roleJobIds', () => {
  it('covers every listing of the role, so the next city does not take its place', () => {
    const role = toDismissedRole({ job_id: 'a', variantJobIds: ['b', 'c'] });
    expect(roleJobIds([role])).toEqual(['a', 'b', 'c']);
  });

  it('lists a job once when two roles share it', () => {
    expect(
      roleJobIds([
        { jobId: 'a', variantJobIds: ['b'] },
        { jobId: 'b', variantJobIds: [] },
      ]),
    ).toEqual(['a', 'b']);
  });

  it('drops empty ids', () => {
    expect(roleJobIds([{ jobId: '', variantJobIds: ['b'] }])).toEqual(['b']);
  });
});

describe('withoutDismissed', () => {
  const groups = [
    { job_id: 'a', status: 'pending' as const },
    { job_id: 'b', status: 'pending' as const },
  ];

  it('hides a pending role waiting on its write', () => {
    expect(withoutDismissed(groups, new Set(['a'])).map((g) => g.job_id)).toEqual(['b']);
  });

  it('keeps a denied role visible on the Denied tab', () => {
    const denied = [{ job_id: 'a', status: 'deny' as const }];
    expect(withoutDismissed(denied, new Set(['a']))).toEqual(denied);
  });

  it('leaves the list alone when nothing is hidden', () => {
    expect(withoutDismissed(groups, new Set())).toEqual(groups);
  });
});

describe('dismissedMessage', () => {
  it('names a single job', () => {
    expect(dismissedMessage([{ title: 'Program Manager' }])).toBe('Denied Program Manager');
  });

  it('counts several', () => {
    expect(dismissedMessage([{ title: 'A' }, { title: 'B' }])).toBe('Denied 2 jobs');
  });
});

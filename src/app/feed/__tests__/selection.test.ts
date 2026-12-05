import { describe, expect, it } from 'vitest';
import { rangeBetween, selectionJobIds } from '../selection';

describe('selectionJobIds', () => {
  it('includes the other cities a row stands for, once each', () => {
    expect(
      selectionJobIds([
        { job_id: 'a', variantJobIds: ['a2', 'a3'] },
        { job_id: 'b', variantJobIds: [] },
        { job_id: 'c', variantJobIds: ['a2'] },
      ]),
    ).toEqual(['a', 'a2', 'a3', 'b', 'c']);
  });

  it('is empty for no rows', () => {
    expect(selectionJobIds([])).toEqual([]);
  });
});

describe('rangeBetween', () => {
  const rows = ['r0', 'r1', 'r2', 'r3', 'r4'];

  it('includes both ends', () => {
    expect(rangeBetween(rows, 1, 3)).toEqual(['r1', 'r2', 'r3']);
  });

  it('works backwards', () => {
    expect(rangeBetween(rows, 3, 1)).toEqual(['r1', 'r2', 'r3']);
  });

  it('stays inside the list', () => {
    expect(rangeBetween(rows, -2, 9)).toEqual(rows);
  });
});

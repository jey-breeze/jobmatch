import { describe, expect, it } from 'vitest';
import { pageWindow } from '../Pagination';

describe('pageWindow', () => {
  it('lists every page when there are few', () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('collapses distant pages to a single gap near the start', () => {
    expect(pageWindow(1, 20)).toEqual([1, 2, 'gap', 20]);
  });

  it('shows gaps on both sides when the current page is in the middle', () => {
    expect(pageWindow(10, 20)).toEqual([1, 'gap', 9, 10, 11, 'gap', 20]);
  });

  it('collapses to a single gap near the end', () => {
    expect(pageWindow(20, 20)).toEqual([1, 'gap', 19, 20]);
  });

  it('never emits an out-of-range page', () => {
    for (const p of pageWindow(10, 20)) {
      if (p === 'gap') continue;
      expect(p).toBeGreaterThanOrEqual(1);
      expect(p).toBeLessThanOrEqual(20);
    }
  });
});

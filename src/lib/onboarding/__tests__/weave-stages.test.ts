import { describe, expect, it } from 'vitest';
import { EMPTY_RESUME_SIGNAL } from '@/lib/types';
import { stageRows } from '../parsing-rows';
import { DROP_MS, SEQUENCE_MS, STAGE_MS, WEAVE_STAGES } from '../weave-stages';

describe('weave stages', () => {
  // Screen 02 drops stage i's pill into row i. If these lists ever fall out of
  // step, "Squaring the Frame" lands on a skills row and the screen starts
  // lying about what it read.
  it('has one row slot per stage', () => {
    expect(stageRows(EMPTY_RESUME_SIGNAL)).toHaveLength(WEAVE_STAGES.length);
  });

  it('keeps every slot filled even when the résumé says nothing', () => {
    const rows = stageRows(EMPTY_RESUME_SIGNAL);
    expect(rows.every((r) => r.value === null)).toBe(true);
    expect(rows.every((r) => r.missing.length > 0)).toBe(true);
  });

  it('leaves room for the drop inside each stage', () => {
    expect(DROP_MS).toBeLessThan(STAGE_MS);
  });

  it('runs the full sequence in five seconds', () => {
    expect(SEQUENCE_MS).toBe(5000);
  });
});

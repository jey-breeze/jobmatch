import { describe, expect, it } from 'vitest';
import { SEQUENCE_MS, STAGE_MS, WEAVE_STAGES } from '../weave-stages';

describe('weave stages', () => {
  it('runs five stages', () => {
    expect(WEAVE_STAGES).toHaveLength(5);
  });

  it('gives each stage a second, so the label can actually be read', () => {
    expect(STAGE_MS).toBe(1000);
  });

  it('runs the full sequence in five seconds', () => {
    expect(SEQUENCE_MS).toBe(5000);
  });

  // The screen holds the last stage until the parse lands, so the sequence is
  // a floor on the wait, not a cap. If it ever grew past a typical parse it
  // would be padding dead time onto every upload.
  it('stays a floor on the wait, not a cap', () => {
    expect(SEQUENCE_MS).toBeLessThanOrEqual(6000);
  });
});

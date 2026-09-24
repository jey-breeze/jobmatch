import { describe, expect, it } from 'vitest';
import { alreadyRecorded, TRACK_STAGES } from '../track';

describe('alreadyRecorded', () => {
  it('offers only the stages a user picks while looking at a posting', () => {
    expect(TRACK_STAGES).toEqual(['saved', 'applied']);
  });

  it('records Applied unless the job is already applied', () => {
    expect(alreadyRecorded('applied', 'applied')).toBe(true);
    for (const status of ['pending', 'save', 'deny', null]) {
      expect(alreadyRecorded('applied', status)).toBe(false);
    }
  });

  it('records Saved unless the job is already saved or further along', () => {
    expect(alreadyRecorded('saved', 'save')).toBe(true);
    expect(alreadyRecorded('saved', 'applied')).toBe(true);
    for (const status of ['pending', 'deny', null]) {
      expect(alreadyRecorded('saved', status)).toBe(false);
    }
  });
});

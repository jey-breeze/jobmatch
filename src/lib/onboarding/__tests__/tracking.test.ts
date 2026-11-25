import { describe, expect, it } from 'vitest';
import { ONBOARDING_STEPS } from '@/lib/analytics/events';
import { finishedStep, SCREEN_STEP } from '../tracking';

describe('SCREEN_STEP', () => {
  it('names every screen with a step the events table accepts', () => {
    for (const step of Object.values(SCREEN_STEP)) expect(ONBOARDING_STEPS).toContain(step);
  });
});

describe('finishedStep', () => {
  it('finishes the screen left behind when moving forward', () => {
    expect(finishedStep('start', 'parsing')).toBe('start');
    expect(finishedStep('start', 'confirm')).toBe('start'); // "I'd rather type it myself"
    expect(finishedStep('parsing', 'confirm')).toBe('parsing');
    expect(finishedStep('parse-failed', 'confirm')).toBe('parse_failed'); // answer the questions instead
    expect(finishedStep('refine', 'ready')).toBe('refine');
  });

  it('finishes the screen they were on when they skip ahead, not the one skipped', () => {
    expect(finishedStep('taste', 'ready')).toBe('taste');
  });

  it('finishes nothing going back or failing', () => {
    expect(finishedStep('confirm', 'start')).toBeNull();
    expect(finishedStep('intent', 'confirm')).toBeNull();
    expect(finishedStep('parsing', 'parse-failed')).toBeNull();
    expect(finishedStep('parse-failed', 'start')).toBeNull();
    expect(finishedStep('start', 'start')).toBeNull();
  });
});

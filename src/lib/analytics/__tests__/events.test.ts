import { describe, expect, it } from 'vitest';
import { ANALYTICS_EVENTS, isAnalyticsEvent, ONBOARDING_STEPS } from '../events';

describe('event vocabulary', () => {
  it('has no duplicates', () => {
    expect(new Set(ANALYTICS_EVENTS).size).toBe(ANALYTICS_EVENTS.length);
  });

  it('uses one naming shape throughout', () => {
    for (const name of ANALYTICS_EVENTS) {
      expect(name, `${name} should be lower_snake_case`).toMatch(/^[a-z][a-z0-9]*(_[a-z0-9]+)*$/);
    }
  });

  // The whole point of the list. The DB CHECK mirrors it, and the two are kept
  // in step by hand — so a name added here without a migration fails at insert,
  // loudly, rather than writing a metric nobody can query.
  it('rejects a name that is not in the vocabulary', () => {
    expect(isAnalyticsEvent('feed_viewed')).toBe(true);
    expect(isAnalyticsEvent('feedViewed')).toBe(false);
    expect(isAnalyticsEvent('open_feed')).toBe(false);
    expect(isAnalyticsEvent('')).toBe(false);
  });

  // These duplicate a domain row. Recording them here would create a second
  // answer free to drift from the table the product actually reads.
  it('excludes anything already recorded as a domain row', () => {
    for (const forbidden of [
      'decision_made',
      'application_stage_changed',
      'contact_interaction_logged',
      'llm_call',
    ]) {
      expect(isAnalyticsEvent(forbidden), `${forbidden} belongs to its own table`).toBe(false);
    }
  });

  it('includes the interview-coach events', () => {
    for (const name of [
      'coach_mic_denied',
      'coach_voice_fallback_to_text',
      'coach_feedback_viewed',
      'coach_retry_prompted',
    ]) {
      expect(isAnalyticsEvent(name), `${name} should be in the vocabulary`).toBe(true);
    }
  });

  it('covers every onboarding screen on disk', () => {
    expect(ONBOARDING_STEPS).toHaveLength(8);
    expect(new Set(ONBOARDING_STEPS).size).toBe(8);
  });
});

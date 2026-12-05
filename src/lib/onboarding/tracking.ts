import type { OnboardingStep } from '@/lib/analytics/events';

/**
 * Which onboarding screen a person reached and which they finished, so a
 * stalled signup shows the exact screen it stopped on. Before this, the only
 * trace was `profiles.onboarding_step`, which is first written on leaving
 * screen 03: everyone who left earlier read as "step 1" (seven of fifteen
 * signups by 2026-11-24), whether they bounced off the upload screen or quit
 * halfway through typing their answers.
 *
 * Pure, so the rules are tested without a browser.
 */

/** The wizard's screens, as OnboardingFlow names them. */
export type OnboardingScreen =
  | 'start'
  | 'parsing'
  | 'parse-failed'
  | 'confirm'
  | 'intent'
  | 'taste'
  | 'refine'
  | 'ready';

/** The analytics name for each screen (`ONBOARDING_STEPS` in events.ts). */
export const SCREEN_STEP: Record<OnboardingScreen, OnboardingStep> = {
  start: 'start',
  parsing: 'parsing',
  'parse-failed': 'parse_failed',
  confirm: 'confirm',
  intent: 'intent',
  taste: 'taste',
  refine: 'refine',
  ready: 'ready',
};

/**
 * How far through the flow each screen is. A failed parse sits level with
 * parsing: both are what happens after the upload, and neither is progress
 * past it.
 */
const POSITION: Record<OnboardingScreen, number> = {
  start: 0,
  parsing: 1,
  'parse-failed': 1,
  confirm: 2,
  intent: 3,
  taste: 4,
  refine: 5,
  ready: 6,
};

/**
 * The screen the person just left counts as finished only when they moved
 * forward. Back, or a failed parse sending them to the start again, finishes
 * nothing. Skipping a screen (Taste's Skip goes straight to Ready) finishes
 * the one they were on, not the one they skipped.
 */
export function finishedStep(from: OnboardingScreen, to: OnboardingScreen): OnboardingStep | null {
  return POSITION[to] > POSITION[from] ? SCREEN_STEP[from] : null;
}

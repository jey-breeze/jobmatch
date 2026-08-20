import { redirect } from 'next/navigation';

/**
 * `/onboarding` now serves the rebuilt flow.
 *
 * The new screens live under `/onboarding/new` while they're being built, but
 * every path into onboarding points here — the auth gate in
 * `resolvePostAuthRedirect` sends anyone without `onboarding_completed_at` to
 * `/onboarding`, so leaving this on the old wizard meant a signed-in user only
 * ever saw the old form unless they typed the new URL themselves.
 *
 * The old `OnboardingWizard` and its step components stay in the tree until
 * the last screen lands, then get deleted along with this redirect when the
 * new flow moves up to this route for good.
 */
export default function OnboardingPage() {
  redirect('/onboarding/new');
}

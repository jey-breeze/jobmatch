import type { ReactNode } from 'react';

/**
 * Onboarding is full-bleed and deliberately outside AppShell: no sidebar, no
 * nav, no theme toggle. The flow is its own world until it hands off to the
 * app — the handoff's completion motion ends with the mark landing in the
 * app's permanent header position, which only reads if it wasn't there all
 * along.
 */
export default function OnboardingNewLayout({ children }: { children: ReactNode }) {
  return (
    <div className="wv-onb min-h-dvh w-full px-0 py-0 md:px-6 md:py-10">{children}</div>
  );
}

import { redirect } from 'next/navigation';
import { createClient, getUser } from '@/lib/supabase/server';
import { getIndexSize } from '@/lib/onboarding/counts';
import { OnboardingFlow } from './OnboardingFlow';

// The resume upload action runs on this route: storage upload, an LLM parse,
// and a rescore of existing matches. Give it headroom above the platform
// default so a slow parse degrades into the parse-failed screen rather than a
// killed function (a 500, which surfaces as the bare error boundary). 60s is
// the Vercel Hobby ceiling.
export const maxDuration = 60;

/**
 * The onboarding flow (design handoff, direction 3a).
 *
 * Seven screens, resume-first: parse, confirm, intent, taste, refine, ready.
 * The live match panel is present throughout and every count on it is real.
 */
export default async function OnboardingPage() {
  const user = await getUser();
  if (!user) {
    redirect('/login?next=/onboarding');
  }

  const supabase = await createClient();
  const indexSize = await getIndexSize(supabase);

  return <OnboardingFlow indexSize={indexSize} />;
}

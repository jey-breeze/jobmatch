import { redirect } from 'next/navigation';
import { createClient, getUser } from '@/lib/supabase/server';
import { getIndexSize } from '@/lib/onboarding/counts';
import { OnboardingFlow } from './OnboardingFlow';

/**
 * The onboarding flow (design handoff, direction 3a).
 *
 * Seven screens, résumé-first: parse, confirm, intent, taste, refine, ready.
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

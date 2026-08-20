import { redirect } from 'next/navigation';
import { createClient, getUser } from '@/lib/supabase/server';
import { getIndexSize } from '@/lib/onboarding/counts';
import { OnboardingFlow } from './OnboardingFlow';

/**
 * The rebuilt onboarding flow (design handoff, direction 3a).
 *
 * Lives at /onboarding/new while it is built screen by screen, so the existing
 * /onboarding wizard — the live signup path — keeps working. It moves to
 * /onboarding and the old wizard is deleted once screen 07 lands.
 */
export default async function OnboardingNewPage() {
  const user = await getUser();
  if (!user) {
    redirect('/login?next=/onboarding/new');
  }

  const supabase = await createClient();
  const indexSize = await getIndexSize(supabase);

  return <OnboardingFlow indexSize={indexSize} />;
}

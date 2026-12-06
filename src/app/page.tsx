import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { WeaveMark } from '@/components/WeaveMark';
import { Wordmark } from '@/components/Wordmark';
import { createClient } from '@/lib/supabase/server';
import { FeatureVisual } from './FeatureVisual';

const INTRO =
  'Weavio tailors your resume, finds roles that fit, and keeps everything organized, so you can spend less time at the screen and more time moving forward.';

export const metadata: Metadata = {
  title: 'Weavio',
  description: INTRO,
};

const FEATURES = [
  {
    title: 'Instant Resume Tailoring',
    body: 'Match your experience to any job description in seconds so you clear the ATS filters.',
  },
  {
    title: 'Streamlined Applications',
    body: 'Track, manage, and accelerate your job pipeline with a single click.',
  },
  {
    title: 'Personalized Interview Prep',
    body: "Practice realistic mock interviews tailored to the specific role and company you're targeting.",
  },
];

// Every link on the page: a 2px clay ring, 2px out.
const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

/**
 * Signed-out landing (design handoff frames 5a to 5d). Its one job: get a
 * visitor to sign up. Top bar, heading, intro, three features, one button,
 * footer, and nothing else: no counts, testimonials, logos or ratings.
 *
 * Colors come only from tokens, never `dark:`, so the page can follow the OS
 * setting for a visitor who has never picked a theme (see globals.css).
 */
export default async function LandingPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // A signed-in visitor never sees the pitch: straight to their app.
  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('onboarding_completed_at')
      .eq('id', user.id)
      .maybeSingle();
    redirect(profile?.onboarding_completed_at ? '/home' : '/onboarding');
  }

  return (
    <div data-landing="" className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="flex items-center justify-between px-5 py-4 md:px-12 md:py-6">
        <Link href="/" aria-label="Weavio" className={`flex items-center gap-1.5 rounded-md md:gap-2 ${FOCUS}`}>
          <WeaveMark size={26} className="h-[22px] w-[22px] md:h-[26px] md:w-[26px]" />
          <Wordmark className="text-[26px] md:text-[30px]" />
        </Link>
        <Link
          href="/login"
          className={`rounded-md py-2.5 pl-3 text-[16px] font-semibold transition-colors hover:text-accent md:p-0 md:text-[17px] ${FOCUS}`}
        >
          Log in
        </Link>
      </header>

      <main className="flex-1 px-5 pt-8 md:mx-auto md:box-content md:w-full md:max-w-[880px] md:px-8 md:pt-[72px] md:text-center">
        <h1 className="text-[36px] font-bold leading-[1.12] tracking-[-0.01em] text-balance md:mx-auto md:max-w-[760px] md:text-[56px] md:leading-[1.1]">
          Tailored applications in seconds, not hours.
        </h1>
        <p className="mt-3.5 text-[17px] leading-[1.6] text-muted text-pretty md:mx-auto md:mt-5 md:max-w-[640px] md:text-[20px]">
          {INTRO}
        </p>

        <div className="mt-11 flex flex-col gap-11 md:mx-auto md:mt-20 md:max-w-[760px] md:gap-16 md:text-left">
          {FEATURES.map((f, i) => (
            <div
              key={f.title}
              className="flex flex-col gap-3.5 md:grid md:grid-cols-[160px_minmax(0,1fr)] md:items-center md:gap-12"
            >
              <FeatureVisual index={i} />
              <div>
                <h2 className="text-[21px] font-bold leading-[1.25] min-[375px]:whitespace-nowrap md:text-[26px]">
                  {f.title}
                </h2>
                <p className="mt-1.5 text-[16px] leading-[1.6] text-muted md:mt-2 md:max-w-[480px] md:text-[18px]">
                  {f.body}
                </p>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-12 md:mt-[72px] md:flex md:justify-center">
          <Link
            href="/signup"
            className={`flex min-h-14 w-full items-center justify-center rounded-xl bg-cta text-[18px] font-bold text-cta-fg shadow-[0_2px_0_var(--cta-shadow)] transition-colors hover:bg-cta-hover md:inline-flex md:min-h-0 md:w-auto md:px-9 md:py-4 md:text-[19px] ${FOCUS}`}
          >
            Get started today
          </Link>
        </div>
      </main>

      <footer className="mt-12 flex justify-center border-t border-border px-5 py-[18px] md:mt-[88px] md:justify-end md:px-12 md:py-6">
        <Link
          href="/privacy"
          className={`rounded-md px-2 py-1.5 text-[14px] text-muted transition-colors hover:text-foreground md:p-0 ${FOCUS}`}
        >
          Privacy
        </Link>
      </footer>
    </div>
  );
}

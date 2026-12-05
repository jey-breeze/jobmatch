import Image from 'next/image';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { WeaveMark } from '@/components/WeaveMark';
import { Wordmark } from '@/components/Wordmark';
import { createClient } from '@/lib/supabase/server';

/**
 * Signed-out landing. Its one job: get a job seeker to sign up.
 *
 * No invented trust signals: no counts, testimonials, logos or ratings. The
 * only claims are what the product does.
 */
const FEATURES = [
  {
    image: '/landing/tailor.png',
    width: 202,
    height: 232,
    title: 'Instant Resume Tailoring',
    body: 'Match your experience to any job description in seconds so you clear the ATS filters.',
  },
  {
    image: '/landing/thumbs-up.png',
    width: 202,
    height: 128,
    title: 'Streamlined Applications',
    body: 'Track, manage, and accelerate your job pipeline with a single click.',
  },
  {
    image: '/landing/interview.png',
    width: 202,
    height: 200,
    title: 'Personalized Interview Prep',
    body: 'Practice realistic mock interviews tailored to the specific role and company you’re targeting.',
  },
];

export default async function LandingPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // A signed-in visitor never sees the pitch; straight to their app.
  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('onboarding_completed_at')
      .eq('id', user.id)
      .maybeSingle();
    redirect(profile?.onboarding_completed_at ? '/home' : '/onboarding');
  }

  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto w-full max-w-[980px] px-5 py-6 sm:px-8 sm:py-9">
        {/* Nav */}
        <nav className="mb-9 flex items-center gap-2.5 sm:mb-10">
          <WeaveMark size={26} />
          <Wordmark className="text-[28px]" />
          <span className="ml-auto">
            <Link
              href="/login"
              className="rounded-lg px-3 py-2 text-[13.5px] font-semibold text-muted transition hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Log in
            </Link>
          </span>
        </nav>

        <div className="max-w-[640px] motion-safe:animate-[wv-rise_400ms_ease-out]">
          <h1 className="m-0 text-[34px] font-bold leading-[1.08] tracking-[-0.025em] text-balance sm:text-[44px]">
            Tailored applications in seconds, not hours.
          </h1>
          <p className="mt-3.5 max-w-[520px] text-[15.5px] leading-[1.55] text-muted text-pretty">
            Weavio tailors your resume, finds roles that fit, and keeps everything organized, so you can spend less
            time at the screen and more time moving forward.
          </p>
        </div>

        <ul className="m-0 mt-10 flex max-w-[640px] list-none flex-col gap-8 p-0 sm:mt-12">
          {FEATURES.map((f) => (
            <li key={f.title} className="flex items-center gap-5 sm:gap-8">
              <div className="flex w-[104px] shrink-0 justify-center sm:w-[150px]">
                {/* Black line art on white: multiply drops the white into the
                    page; in dark mode, invert and lighten do the same. */}
                <Image
                  src={f.image}
                  alt=""
                  width={f.width}
                  height={f.height}
                  sizes="(min-width: 640px) 150px, 104px"
                  className="h-auto w-full mix-blend-multiply dark:mix-blend-lighten dark:invert"
                />
              </div>
              <div className="min-w-0">
                <h2 className="m-0 text-[18px] font-bold sm:text-[20px]">{f.title}</h2>
                <p className="m-0 mt-1.5 text-[14.5px] leading-[1.5] text-muted text-pretty">{f.body}</p>
              </div>
            </li>
          ))}
        </ul>

        <div className="mt-10 sm:mt-12">
          <Link
            href="/signup"
            className="inline-block rounded-[12px] bg-accent-dark px-6 py-3 text-center text-[15px] font-bold text-accent-fg transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            Get started today
          </Link>
        </div>

        <footer className="mt-14 border-t border-border pt-5 text-[12.5px] text-muted">
          <Link href="/privacy" className="hover:text-foreground hover:underline">
            Privacy
          </Link>
        </footer>
      </div>
    </div>
  );
}

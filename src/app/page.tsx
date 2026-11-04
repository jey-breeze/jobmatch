import Link from 'next/link';
import { redirect } from 'next/navigation';
import { WeaveMark } from '@/components/WeaveMark';
import { Wordmark } from '@/components/Wordmark';
import { createClient } from '@/lib/supabase/server';
import { TEASER_ROWS } from './teaser-data';

/**
 * Signed-out landing. Its one job: get a job seeker to "Create your feed".
 *
 * No invented trust signals — no counts, testimonials, logos, ratings. The
 * only claims are the product itself and "Free while in beta. Your résumé
 * stays yours." A prelaunch product that fakes social proof gets caught.
 */
export default async function LandingPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // A signed-in visitor never sees the pitch — straight to their app.
  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('onboarding_completed_at')
      .eq('id', user.id)
      .maybeSingle();
    redirect(profile?.onboarding_completed_at ? '/home' : '/onboarding');
  }

  const features = [
    {
      title: 'One feed, many boards',
      body: 'Greenhouse, Lever, Ashby, Remotive, RemoteOK and more — aggregated and deduplicated.',
    },
    {
      title: 'A score you can interrogate',
      body: 'Every job gets a match score with a plain-language reason and a full breakdown.',
    },
    {
      title: 'It learns your taste',
      body: 'Save, apply, deny — your decisions retrain the ranking, so the feed sharpens with use.',
    },
  ];

  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto w-full max-w-[980px] px-5 py-6 sm:px-8 sm:py-9">
        {/* Nav */}
        <nav className="mb-9 flex items-center gap-2.5 sm:mb-10">
          <WeaveMark size={26} />
          <Wordmark className="text-[28px]" />
          <span className="ml-auto flex items-center gap-1.5 sm:gap-2.5">
            <Link
              href="/login"
              className="rounded-lg px-3 py-2 text-[13.5px] font-semibold text-muted transition hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Log in
            </Link>
            <Link
              href="/signup"
              className="hidden rounded-[11px] bg-accent-dark px-4 py-2.5 text-[13.5px] font-bold text-accent-fg transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground sm:inline-block"
            >
              Create your feed
            </Link>
          </span>
        </nav>

        {/* Hero. Three blocks so mobile flows headline -> teaser -> CTA (show
            the product before the ask), while desktop keeps the text in column
            one and the teaser beside it. */}
        <div className="grid items-center gap-x-12 gap-y-6 lg:grid-cols-[1.05fr_1fr]">
          <div className="motion-safe:animate-[wv-rise_400ms_ease-out] lg:col-start-1 lg:row-start-1">
            <h1 className="m-0 text-[34px] font-bold leading-[1.08] tracking-[-0.025em] text-balance sm:text-[44px]">
              Every job board. One feed, scored for you.
            </h1>
            <p className="mt-3.5 max-w-[420px] text-[15.5px] leading-[1.55] text-muted text-pretty">
              Weavio pulls listings from the boards you care about and scores each one against what
              you actually want — then learns from every decision you make.
            </p>
          </div>

          {/* Woven teaser — each row tucks under the previous, top row on top. */}
          <div className="flex flex-col lg:col-start-2 lg:row-span-2 lg:row-start-1">
            {TEASER_ROWS.map((row, i) => (
              <div
                key={row.title}
                style={{ animationDelay: `${i * 60}ms` }}
                className={[
                  'flex items-center gap-3 rounded-[14px] border border-border bg-surface px-[18px] motion-safe:animate-[wv-rise_400ms_ease-out] motion-safe:[animation-fill-mode:backwards]',
                  i === 0
                    ? 'z-[3] py-3.5 shadow-[0_14px_34px_-14px_rgba(60,40,20,.28)]'
                    : i === 1
                      ? 'z-[2] mx-[14px] -mt-1.5 py-[13px] shadow-[0_10px_26px_-14px_rgba(60,40,20,.22)]'
                      : 'z-[1] mx-[28px] -mt-1.5 py-[13px] opacity-[.85]',
                ].join(' ')}
              >
                <span className="min-w-0 flex-1 truncate text-[14.5px]">
                  <span className="font-semibold">{row.title}</span>
                  <span className="text-[13px] text-muted"> · {row.company}</span>
                </span>
                <span
                  className={[
                    'shrink-0 font-bold tabular-nums',
                    i === 0 ? 'text-[16px] text-accent-dark' : 'text-[15px] text-muted',
                  ].join(' ')}
                >
                  {row.score}
                </span>
              </div>
            ))}
            <p className="mx-[28px] mt-3.5 text-[11px] font-bold uppercase tracking-[0.08em] text-muted">
              Your feed, ranked
            </p>
          </div>

          <div className="lg:col-start-1 lg:row-start-2">
            <div className="flex flex-col gap-2.5 sm:flex-row">
              <Link
                href="/signup"
                className="rounded-[12px] bg-accent-dark px-6 py-3 text-center text-[15px] font-bold text-accent-fg transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
              >
                Create your feed
              </Link>
              <Link
                href="/login"
                className="rounded-[12px] border border-border-strong bg-surface px-6 py-3 text-center text-[15px] font-semibold transition hover:bg-surface/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Log in
              </Link>
            </div>
            <p className="mt-4 text-[13px] text-muted">Free while in beta. Your résumé stays yours.</p>
          </div>
        </div>

        {/* Features */}
        <div className="mt-12 grid gap-3 sm:mt-14 sm:grid-cols-3 sm:gap-4">
          {features.map((f) => (
            <div key={f.title} className="flex items-start gap-2.5">
              <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent" />
              <div className="min-w-0">
                <p className="m-0 text-[13.5px] font-semibold">{f.title}</p>
                <p className="m-0 text-[12.5px] leading-[1.45] text-muted">{f.body}</p>
              </div>
            </div>
          ))}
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

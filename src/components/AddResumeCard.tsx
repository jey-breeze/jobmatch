import Link from 'next/link';
import { cx } from '@/components/ui';

/**
 * The nudge for someone who skipped the résumé in onboarding (or whose upload
 * couldn't be read). Onboarding lets people start from a few answers, because
 * asking for a file up front was where most stalled signups stopped
 * (2026-11-24). The résumé still matters: it adds skills and years of
 * experience to every score, and the tailoring tools need one. So it's asked
 * for again where it pays off, on Home and in the feed, until there is one.
 *
 * `card` for Home, `line` for the feed, where a full card would push the jobs
 * down.
 */
export function AddResumeCard({ variant = 'card', className }: { variant?: 'card' | 'line'; className?: string }) {
  if (variant === 'line') {
    return (
      <p
        className={cx(
          'm-0 flex flex-wrap items-baseline gap-x-2 gap-y-1 rounded-[11px] border border-border bg-surface px-[14px] py-[10px] text-[13px] text-muted',
          className,
        )}
      >
        <span>Matching on your answers only. Add your résumé for sharper scores.</span>
        <Link href="/settings/resume" className="font-semibold text-accent-dark underline-offset-2 hover:underline">
          Add résumé →
        </Link>
      </p>
    );
  }

  return (
    <section
      aria-label="Add your résumé"
      className={cx('rounded-[14px] border border-border bg-surface px-[18px] py-[16px]', className)}
    >
      <h2 className="m-0 text-[15px] font-bold tracking-[-0.01em] text-foreground">
        Add your résumé for sharper matches
      </h2>
      <p className="m-0 mt-[5px] max-w-[60ch] text-[13px] leading-[1.55] text-muted [text-wrap:pretty]">
        Weavio is matching you on the answers you gave. Your résumé adds your skills and years of experience to every
        score, and it&rsquo;s what Weavio tailors when you want a résumé or cover letter for a job.
      </p>
      <Link
        href="/settings/resume"
        className="mt-[12px] inline-block rounded-[10px] bg-accent-strong px-[16px] py-[8px] text-[13.5px] font-semibold text-accent-fg transition-colors duration-140 hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        Upload résumé
      </Link>
    </section>
  );
}

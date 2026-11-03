'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { concreteLocations, type MatchCounts } from '@/lib/onboarding/counts';
import { receiptLine, type RefineState } from '@/lib/onboarding/refine';
import type { ResumeSignal } from '@/lib/types';
import { finishOnboarding, getPanelData, type PreviewMatch } from '../flow-actions';
import { WeavingMark } from '../components/WeavingMark';
import { StepChips } from '../components/StepChips';
import { ContentColumn, OnboardingCard } from '../components/chrome';

/**
 * Screen 07 — Ready. First value, no confetti.
 *
 * The payoff: one real job, scored, with somewhere to go. Onboarding is marked
 * complete on arrival rather than behind a button — the user has finished the
 * flow, and gating the flag on a click would strand anyone who closes the tab
 * here and has to walk all six screens again.
 *
 * Every CTA points somewhere that exists. The prototype's "Draft my
 * application", "Sharpen my résumé" and "Import applications" describe features
 * this app doesn't have yet, so rather than ship three buttons that do nothing,
 * each one keeps its intent and points at the real surface that serves it.
 * Flagged in the PR — they should become the drafted-application flow once that
 * exists.
 */

const STRAND_INTERVAL_MS = 175; // four strands over ~700ms, per the handoff

export function ReadyScreen({
  signal,
  refine,
  titles,
  locations,
  workModes,
  industries,
  seniority,
  intentLabel,
}: {
  signal: ResumeSignal | null;
  refine: RefineState;
  titles: string[];
  locations: string[];
  workModes: string[];
  industries: string[];
  seniority: string[];
  intentLabel: string;
}) {
  const [counts, setCounts] = useState<MatchCounts | null>(null);
  const [preview, setPreview] = useState<PreviewMatch | null>(null);
  const [strands, setStrands] = useState(0);
  const [scored, setScored] = useState<number | null>(null);
  const [finishError, setFinishError] = useState<string | null>(null);
  const finished = useRef(false);

  // Reaching this screen IS completing onboarding — and it's where the feed
  // gets filled. Nothing else scored a new user's matches, so without this the
  // user landed on an empty feed straight after being told how many matches
  // they had.
  useEffect(() => {
    if (finished.current) return;
    finished.current = true;
    finishOnboarding({
      titles,
      seniority,
      locations,
      industries,
      remoteModes: workModes,
      target: refine.target * 1000,
      salaryFloor: refine.floor * 1000,
      salaryFloorEnabled: refine.floorOn,
      unlistedPay: refine.unlisted,
      dealbreakers: refine.dealbreakers,
      step: 7,
    }).then((r) => {
      // `scored` alone is not proof of success — the action returns
      // `{ error, scored: 0 }` on an expired session, which would otherwise
      // unlock the CTA and send the user to a feed that was never scored.
      if (r.error) setFinishError(r.error);
      else setScored(r.scored);
    });
  }, [titles, seniority, locations, industries, workModes, refine]);

  useEffect(() => {
    getPanelData(
      {
        titles,
        locations: concreteLocations(locations),
        seniority,
        industries,
        remoteModes: workModes,
        dealbreakers: refine.dealbreakers,
        salaryFloor: refine.floorOn ? refine.floor * 1000 : null,
        hideUnlisted: refine.unlisted === 'hide',
        target: refine.target * 1000,
      },
      signal,
    ).then((data) => {
      if (data.counts) setCounts(data.counts);
      setPreview(data.preview);
    });
  }, [titles, locations, seniority, industries, workModes, refine, signal]);

  // The mark finishes weaving as the screen settles. No confetti — the handoff
  // is explicit, and the completion IS the mark becoming whole.
  useEffect(() => {
    if (strands >= 4) return;
    const t = setTimeout(() => setStrands((n) => n + 1), STRAND_INTERVAL_MS);
    return () => clearTimeout(t);
  }, [strands]);

  const pills = [
    seniority.length > 0 ? seniority.map(cap).join(' · ') : null,
    industries.length > 0 ? industries.slice(0, 2).join(' · ') : null,
    [locations[0], workModes.includes('remote') ? 'Remote' : null].filter(Boolean).join(' · ') ||
      null,
    `$${refine.target}k target`,
  ].filter((p): p is string => Boolean(p));

  return (
    <OnboardingCard>
      <ContentColumn>
        <StepChips current={6} />

        <h1 className="m-0 text-[30px] font-bold leading-[1.15] tracking-[-0.01em] text-[var(--wv-ink)] md:text-[34px]">
          Your Weavio is ready.
        </h1>
        <p className="mt-1.5 text-[15px] text-[var(--wv-muted)]">
          {counts && counts.strong !== null
            ? `${counts.strong.toLocaleString()} of your ${counts.total.toLocaleString()} matches are strong fits. Start with this one.`
            : counts
              ? `${counts.total.toLocaleString()} matches are waiting. Start with this one.`
              : "Here's a quick read before you dive in."}
        </p>

        {preview ? (
          <div
            className="mt-6 rounded-[14px] bg-[var(--wv-surface)] px-5 py-[18px] text-[var(--wv-ink)]"
            style={{ border: '1px solid var(--wv-accent-strong)' }}
          >
            <div className="flex flex-wrap items-baseline gap-x-[10px] gap-y-1">
              <span className="text-[17px] font-bold">{preview.title}</span>
              <span className="ml-auto rounded-full bg-[var(--wv-accent-soft)] px-[10px] py-[3px] text-[12px] font-bold text-[var(--wv-accent-strong)]">
                {preview.score}% match
              </span>
            </div>
            <div className="mt-1 text-[13.5px] text-[var(--wv-muted)]">
              {[
                preview.company,
                formatPay(preview.salaryMin, preview.salaryMax),
                preview.remoteMode === 'remote' ? 'remote' : preview.location,
              ]
                .filter(Boolean)
                .join(' · ')}
            </div>
          </div>
        ) : null}

        {/*
          The CTA lives outside the preview card on purpose. It used to sit
          inside it, which meant a user whose filters returned no previewable
          job lost the primary action along with the card and had no way
          forward but a secondary tile.
        */}
        <div className="mt-[14px] flex flex-wrap items-center gap-[10px]">
          {finishError !== null ? (
            <Link
              href="/login?next=/onboarding"
              className="rounded-[10px] bg-[var(--wv-accent-strong)] px-[18px] py-[10px] text-[14px] font-bold text-white transition-colors duration-150 hover:bg-[var(--wv-accent-press)]"
            >
              Sign in again
            </Link>
          ) : scored === null ? (
            // Deliberately not a link yet: sending the user to the feed before
            // scoring finishes is exactly the empty-feed problem this screen
            // exists to avoid.
            <span className="rounded-[10px] bg-[rgba(42,35,32,.1)] px-[18px] py-[10px] text-[14px] font-bold text-[rgba(42,35,32,.4)]">
              Building your feed…
            </span>
          ) : (
            <Link
              href="/home"
              className="rounded-[10px] bg-[var(--wv-accent-strong)] px-[18px] py-[10px] text-[14px] font-bold text-white transition-colors duration-150 hover:bg-[var(--wv-accent-press)]"
            >
              Open my feed
            </Link>
          )}
          <span
            className={
              finishError !== null
                ? 'text-[13px] text-[var(--wv-danger,#b3261e)]'
                : 'text-[13px] text-[var(--wv-muted)]'
            }
          >
            {finishError !== null
              ? finishError
              : scored === null
                ? 'scoring your matches now'
                : preview
                  ? 'this role is at the top of it'
                  : 'everything we found is waiting there'}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-[10px] sm:grid-cols-3">
          <SecondaryTile
            href="/home"
            title={counts ? `See all ${counts.total.toLocaleString()}` : 'See all matches'}
            sub={
              counts
                ? counts.strong === null
                  ? `${counts.unlisted} with no pay posted`
                  : `${counts.strong} strong · ${counts.unlisted} with no pay posted`
                : 'your full list'
            }
          />
          <SecondaryTile
            href="/settings/resume"
            title="Check what we read"
            sub={
              signal
                ? `${signal.skills.length} skills, ${signal.titles.length} titles`
                : 'review the parse'
            }
          />
          <SecondaryTile
            href="/tracker"
            title="Track applications"
            sub="saved and applied roles land here"
          />
        </div>

        <div className="mt-auto pt-6 text-[13px] leading-[1.5] text-[var(--wv-muted)]">
          {receiptLine(refine)} Salary, company stage and deal-breakers can be refined anytime from
          your profile.
        </div>
      </ContentColumn>

      <div
        className="flex w-full shrink-0 flex-col items-center gap-4 border-t bg-[var(--wv-surface)] px-6 py-8 md:w-72 md:border-l md:border-t-0 md:py-[26px]"
        style={{ borderColor: 'var(--wv-line)' }}
      >
        <WeavingMark size={112} strands={strands} />
        <div className="flex flex-wrap justify-center gap-1.5">
          {pills.map((pill) => (
            <span
              key={pill}
              className="rounded-full px-[11px] py-[5px] text-[12.5px]"
              style={{ background: 'rgba(42,35,32,.06)', color: 'var(--wv-muted)' }}
            >
              {pill}
            </span>
          ))}
          <span
            className="rounded-full px-[11px] py-[5px] text-[12.5px]"
            style={{ background: 'var(--wv-accent-soft)', color: 'var(--wv-accent-strong)' }}
          >
            {intentLabel}
          </span>
        </div>
      </div>
    </OnboardingCard>
  );
}

function SecondaryTile({ href, title, sub }: { href: string; title: string; sub: string }) {
  return (
    <Link
      href={href}
      className="rounded-xl bg-[var(--wv-surface)] px-[14px] py-[15px] transition-colors duration-150 hover:border-[var(--wv-accent-strong)]"
      style={{ border: '1px solid var(--wv-line)' }}
    >
      <div className="text-[14.5px] font-bold text-[var(--wv-ink)]">{title}</div>
      <div className="mt-[3px] text-[12.5px] text-[var(--wv-muted)]">{sub}</div>
    </Link>
  );
}

function formatPay(min: number | null, max: number | null): string | null {
  if (min == null && max == null) return null;
  const k = (n: number) => `$${Math.round(n / 1000)}k`;
  if (min != null && max != null) return `${k(min)}–${k(max)}`;
  return k((min ?? max) as number);
}

function cap(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

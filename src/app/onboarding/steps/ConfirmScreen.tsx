'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { MatchCounts } from '@/lib/onboarding/counts';
import type { ResumeSignal } from '@/lib/types';
import { getPanelData, type PreviewMatch } from '../flow-actions';
import { LiveBar, LivePanel } from '../LivePanel';
import { AddChip, Chip, GroupLabel } from '../components/Chip';
import { StepDiamonds } from '../components/StepDiamonds';
import {
  ContentColumn,
  FooterRow,
  GhostButton,
  OnboardingCard,
  PrimaryButton,
  ScreenTitle,
} from '../components/chrome';

/**
 * Screen 03 — Confirm. "Here's what we read. Fix anything we got wrong."
 *
 * The confirmation half of the flow's first rule: we extracted, now the user
 * corrects. ✦ marks everything that came from the résumé, so it stays obvious
 * what was read versus what they chose.
 *
 * The panel counts for real from here on. Counts refetch on a debounce and the
 * previous number is held while a request is in flight — the handoff forbids
 * flashing 0 or a skeleton, because a momentary 0 reads as "nothing matches
 * you" rather than "still counting".
 */

const COUNT_DEBOUNCE_MS = 250;

/** The levels the handoff shows. Anything read off the résumé is added to it. */
const BASE_SENIORITY = ['mid', 'senior', 'staff', 'principal', 'director'] as const;

const SENIORITY_LABELS: Record<string, string> = {
  intern: 'Intern',
  junior: 'Junior',
  mid: 'Mid',
  senior: 'Senior',
  staff: 'Staff',
  principal: 'Principal',
  director: 'Director',
  vp: 'VP',
  exec: 'Executive',
};

const ANYWHERE = 'Anywhere in the US';

export interface ConfirmValue {
  titles: string[];
  seniority: string[];
  locations: string[];
}

export function ConfirmScreen({
  signal,
  resumeSourced,
  value,
  onChange,
  onCounts,
  onBack,
  onNext,
}: {
  signal: ResumeSignal | null;
  /** Values that came from the résumé — drives ✦. */
  resumeSourced: string[];
  value: ConfirmValue;
  onChange: (next: ConfirmValue) => void;
  /**
   * Lifts the latest counts to the flow. Screen 04 shows the same number —
   * intent changes what the app does with the list, never the list itself —
   * so it reuses this rather than re-querying for an identical answer.
   */
  onCounts?: (counts: MatchCounts) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const sourced = useMemo(() => new Set(resumeSourced), [resumeSourced]);

  // Options are the union of what we read and what the user has added, so a
  // chip never disappears once it exists.
  const [extraTitles, setExtraTitles] = useState<string[]>([]);
  const titleOptions = useMemo(
    () => unique([...(signal?.titles ?? []), ...value.titles, ...extraTitles]),
    [signal, value.titles, extraTitles],
  );

  const seniorityOptions = useMemo(
    () => unique([...BASE_SENIORITY, ...(signal?.seniority ? [signal.seniority] : []), ...value.seniority]),
    [signal, value.seniority],
  );

  const locationOptions = useMemo(
    () => unique([...(signal?.location ? [signal.location] : []), ...value.locations, ANYWHERE]),
    [signal, value.locations],
  );

  const { counts, preview, stale } = useLiveCounts(value, signal);

  // Report counts upward as they land, so the next screen can carry them.
  useEffect(() => {
    if (counts) onCounts?.(counts);
  }, [counts, onCounts]);

  function toggle(key: keyof ConfirmValue, option: string) {
    const current = value[key];
    onChange({
      ...value,
      [key]: current.includes(option)
        ? current.filter((v) => v !== option)
        : [...current, option],
    });
  }

  const canContinue = value.titles.length > 0;

  return (
    <OnboardingCard>
      <ContentColumn>
        <StepDiamonds step={2} label="Step 2 of 6" />

        <div className="wv-enter">
          <ScreenTitle>Here&rsquo;s what we read. Fix anything we got wrong.</ScreenTitle>
          <p className="mb-[22px] mt-1.5 text-[15px] leading-[1.55] text-[var(--wv-muted)]">
            Tap to turn a value off or on.{' '}
            <span className="font-bold text-[var(--wv-accent-strong)]">✦</span> marks what came from
            your résumé.
          </p>
        </div>

        <GroupLabel>Titles you&rsquo;d apply to</GroupLabel>
        <div className="flex flex-wrap gap-2">
          {titleOptions.map((title) => (
            <Chip
              key={title}
              label={title}
              selected={value.titles.includes(title)}
              fromResume={sourced.has(title)}
              onToggle={() => toggle('titles', title)}
            />
          ))}
          <AddChip
            label="+ Add a title"
            placeholder="Job title"
            onAdd={(title) => {
              setExtraTitles((t) => unique([...t, title]));
              if (!value.titles.includes(title)) {
                onChange({ ...value, titles: [...value.titles, title] });
              }
            }}
          />
        </div>

        <GroupLabel className="mt-6">Seniority</GroupLabel>
        <div className="flex flex-wrap gap-2">
          {seniorityOptions.map((level) => (
            <Chip
              key={level}
              label={SENIORITY_LABELS[level] ?? level}
              selected={value.seniority.includes(level)}
              fromResume={sourced.has(level)}
              onToggle={() => toggle('seniority', level)}
            />
          ))}
        </div>

        <GroupLabel className="mt-6">Where</GroupLabel>
        <div className="flex flex-wrap gap-2">
          {locationOptions.map((place) => (
            <Chip
              key={place}
              label={place}
              selected={value.locations.includes(place)}
              fromResume={sourced.has(place)}
              onToggle={() => toggle('locations', place)}
            />
          ))}
          <AddChip
            label="+ Add a place"
            placeholder="City or region"
            onAdd={(place) => {
              if (!value.locations.includes(place)) {
                onChange({ ...value, locations: [...value.locations, place] });
              }
            }}
          />
        </div>

        <FooterRow>
          <GhostButton onClick={onBack}>Back</GhostButton>
          <PrimaryButton className="ml-auto" disabled={!canContinue} onClick={onNext}>
            Looks right
          </PrimaryButton>
        </FooterRow>
      </ContentColumn>

      <LivePanel
        count={counts?.total ?? null}
        progress={counts ? barPercent(counts.total) : 0}
        health={
          stale ? (
            <span className="text-[var(--wv-muted)]">
              {counts ? healthLine(counts.total) : 'Waiting on a count…'}
              <span className="mt-1.5 block h-px w-full animate-pulse bg-[var(--wv-accent)]/40" />
              <span className="mt-1 block text-[12px]">Reconnecting…</span>
            </span>
          ) : counts ? (
            healthLine(counts.total)
          ) : (
            'Counting your matches…'
          )
        }
        stats={[
          { label: 'Remote', value: counts?.remote ?? null },
          { label: 'Post pay', value: counts?.disclosed ?? null },
          { label: 'Strong fits', value: counts?.strong ?? null },
        ]}
      >
        {preview ? <PreviewCard preview={preview} /> : null}
      </LivePanel>

      <LiveBar
        count={counts?.total ?? null}
        summary={
          counts ? (
            <>
              matches
              <br />
              {counts.remote} remote · {counts.strong} strong
            </>
          ) : (
            'Counting…'
          )
        }
        actions={
          <>
            <GhostButton onClick={onBack}>Back</GhostButton>
            <PrimaryButton className="flex-1" disabled={!canContinue} onClick={onNext}>
              Looks right
            </PrimaryButton>
          </>
        }
      />
    </OnboardingCard>
  );
}

function PreviewCard({ preview }: { preview: PreviewMatch }) {
  const meta = [
    preview.company,
    preview.remoteMode === 'remote' ? 'Remote' : preview.location,
    formatPay(preview.salaryMin, preview.salaryMax),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div
      className="mt-[18px] rounded-[11px] p-3"
      style={{ border: '1px solid rgba(42,35,32,.12)' }}
    >
      <div className="text-[13.5px] font-bold text-[var(--wv-ink)]">{preview.title}</div>
      <div className="mt-0.5 text-[12.5px] text-[var(--wv-muted)]">{meta}</div>
      <span className="mt-[7px] inline-block rounded-full bg-[var(--wv-accent-soft)] px-[9px] py-[3px] text-[11px] font-bold text-[var(--wv-accent-strong)]">
        {preview.score}% match
      </span>
    </div>
  );
}

/**
 * Fetches counts on a debounce, holding the previous value while in flight.
 * A stale-response guard keeps a slow earlier request from overwriting a
 * newer one.
 */
function useLiveCounts(value: ConfirmValue, signal: ResumeSignal | null) {
  const [counts, setCounts] = useState<MatchCounts | null>(null);
  const [preview, setPreview] = useState<PreviewMatch | null>(null);
  const [stale, setStale] = useState(false);
  const requestId = useRef(0);

  const key = JSON.stringify(value);

  useEffect(() => {
    const id = ++requestId.current;
    const timer = setTimeout(() => {
      getPanelData(
        {
          titles: value.titles,
          // "Anywhere in the US" is a stance, not a place to match against a
          // job's location text, so it never reaches the query.
          locations: value.locations.filter((l) => l !== ANYWHERE),
          remoteModes: [],
          dealbreakers: [],
          salaryFloor: null,
          hideUnlisted: false,
          target: null,
        },
        signal,
      ).then((data) => {
        // Ignore a response a newer request has already superseded.
        if (id !== requestId.current) return;

        if (data.counts) {
          setCounts(data.counts);
          setStale(false);
        } else {
          // Keep the last good number and mark it stale rather than showing 0
          // or hanging on "counting" — a 0 reads as "nothing matches you".
          setStale(true);
        }
        setPreview(data.preview);
      });
    }, COUNT_DEBOUNCE_MS);

    return () => clearTimeout(timer);
    // `key` captures the whole answer set; signal is stable for this screen.
  }, [key, signal, value.titles, value.locations]);

  return { counts, preview, stale };
}

/** The handoff's health thresholds. */
function healthLine(total: number): string {
  if (total > 120) return 'Broad — keep narrowing.';
  if (total > 30) return 'A focused, healthy list.';
  return 'Very tight — consider loosening something.';
}

/** Fill scales to 100% at 240 matches, matching the handoff's total/2.4. */
function barPercent(total: number): number {
  return Math.min(100, Math.round(total / 2.4));
}

function formatPay(min: number | null, max: number | null): string | null {
  if (min == null && max == null) return null;
  const k = (n: number) => `$${Math.round(n / 1000)}k`;
  if (min != null && max != null) return `${k(min)}–${k(max)}`;
  return k((min ?? max) as number);
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

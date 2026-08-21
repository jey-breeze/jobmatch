'use client';

import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { COMMON_INDUSTRIES } from '@/lib/resume/skills';
import { concreteLocations, type MatchCounts } from '@/lib/onboarding/counts';
import type { ResumeSignal } from '@/lib/types';
import { getPanelData } from '../flow-actions';
import { LiveBar, LivePanel } from '../LivePanel';
import { Chip, GroupLabel } from '../components/Chip';
import { StepDiamonds } from '../components/StepDiamonds';
import {
  ContentColumn,
  FooterRow,
  GhostButton,
  OnboardingCard,
  PrimaryButton,
  ScreenBody,
  ScreenTitle,
  TextLink,
} from '../components/chrome';

/**
 * Screen 05 — Taste. "What kind of work feels right?"
 *
 * Last screen before first value. Two controls with deliberately different
 * jobs:
 *
 *   Work modes FILTER. `jobs.remote_mode` is a real column, so toggling these
 *   genuinely changes which postings are in the list, and the panel moves.
 *
 *   Industries RANK. There is no industry field on a job, and deriving one
 *   from description text does not work: "education" appears in 23% of all
 *   postings because they list an education requirement, "software" in 36%.
 *   Tagging on that basis would move the count by a meaningless amount and put
 *   healthcare-benefits jobs in a healthcare filter. They feed the scorer's
 *   industry_match instead — a real signal, applied to ordering — and the
 *   panel says so rather than implying a filter that isn't there.
 */

const COUNT_DEBOUNCE_MS = 250;
const VISIBLE_INDUSTRIES = 6;

const WORK_MODES = [
  { value: 'remote', label: 'Remote', sub: 'Anywhere' },
  { value: 'hybrid', label: 'Hybrid', sub: '1–3 days in' },
  { value: 'onsite', label: 'Onsite', sub: 'Every day' },
] as const;

export interface TasteValue {
  industries: string[];
  workModes: string[];
}

export function TasteScreen({
  signal,
  resumeSourced,
  confirmTitles,
  confirmLocations,
  confirmSeniority,
  value,
  onChange,
  onBack,
  onSkip,
  onNext,
}: {
  signal: ResumeSignal | null;
  resumeSourced: string[];
  confirmTitles: string[];
  confirmLocations: string[];
  confirmSeniority: string[];
  value: TasteValue;
  onChange: (next: TasteValue) => void;
  onBack: () => void;
  /** Jumps past Refine straight to Ready — refinement is optional. */
  onSkip: () => void;
  onNext: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const sourced = new Set(resumeSourced);

  // Everything read off the résumé stays visible even when collapsed —
  // hiding a ✦ value behind "show more" would bury what we told the user we
  // found.
  const preferred = COMMON_INDUSTRIES.filter(
    (i) => sourced.has(i) || value.industries.includes(i),
  );
  const rest = COMMON_INDUSTRIES.filter((i) => !preferred.includes(i));
  const shown = expanded
    ? [...preferred, ...rest]
    : [...preferred, ...rest].slice(0, Math.max(VISIBLE_INDUSTRIES, preferred.length));
  const hiddenCount = COMMON_INDUSTRIES.length - shown.length;

  const { counts, delta } = useTasteCounts(
    value,
    confirmTitles,
    confirmLocations,
    confirmSeniority,
    signal,
  );

  function toggleIndustry(name: string) {
    onChange({
      ...value,
      industries: value.industries.includes(name)
        ? value.industries.filter((v) => v !== name)
        : [...value.industries, name],
    });
  }

  function toggleMode(mode: string) {
    const next = value.workModes.includes(mode)
      ? value.workModes.filter((v) => v !== mode)
      : [...value.workModes, mode];
    // Never let the user filter themselves down to nothing here — the handoff
    // reserves emptiable results for the hard floor and deal-breakers alone.
    if (next.length === 0) return;
    onChange({ ...value, workModes: next });
  }

  return (
    <OnboardingCard>
      <ContentColumn>
        <StepDiamonds step={4} label="Step 4 of 6" />

        <div className="wv-enter">
          <ScreenTitle>What kind of work feels right?</ScreenTitle>
          <ScreenBody>
            Pick anything you&rsquo;d be open to — the count on the right follows along.
          </ScreenBody>
        </div>

        <GroupLabel className="mt-5">Industries</GroupLabel>
        <div className="flex flex-wrap gap-2">
          {shown.map((name) => (
            <Chip
              key={name}
              label={name}
              selected={value.industries.includes(name)}
              fromResume={sourced.has(name)}
              onToggle={() => toggleIndustry(name)}
            />
          ))}
          {hiddenCount > 0 ? (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="rounded-full bg-transparent px-[15px] py-[9px] text-[14px] font-medium text-[var(--wv-accent-strong)] transition-colors duration-150 hover:bg-[var(--wv-accent-soft)]"
              style={{ border: '1px dashed rgba(42,35,32,.26)' }}
            >
              Show {hiddenCount} more
            </button>
          ) : null}
        </div>

        <GroupLabel className="mt-6">How much office?</GroupLabel>
        <div className="flex flex-col gap-[9px] sm:flex-row">
          {WORK_MODES.map((mode) => {
            const on = value.workModes.includes(mode.value);
            return (
              <button
                key={mode.value}
                type="button"
                aria-pressed={on}
                onClick={() => toggleMode(mode.value)}
                className={cx(
                  'flex flex-1 items-center gap-2 rounded-xl px-4 py-[14px] text-left transition-colors duration-150 sm:flex-col sm:items-start sm:gap-[3px]',
                  on
                    ? 'bg-[var(--wv-accent-strong)]'
                    : 'bg-[var(--wv-surface)] hover:border-[var(--wv-accent-strong)]',
                )}
                style={{
                  border: `1px solid ${on ? 'var(--wv-accent-strong)' : 'rgba(42,35,32,.16)'}`,
                }}
              >
                <span
                  className="text-[15px] font-bold"
                  style={{ color: on ? '#fff' : 'var(--wv-ink)' }}
                >
                  {mode.label}
                </span>
                <span
                  className="ml-auto text-[12.5px] sm:ml-0"
                  style={{ color: on ? 'rgba(255,255,255,.85)' : 'var(--wv-muted)' }}
                >
                  {mode.sub}
                </span>
              </button>
            );
          })}
        </div>

        <p className="mt-[22px] text-[13.5px] leading-[1.55] text-[var(--wv-muted)]">
          Salary, company stage and deal-breakers come next — or skip them and refine later from
          your dashboard.
        </p>

        <FooterRow>
          <GhostButton onClick={onBack}>Back</GhostButton>
          <span className="ml-auto flex items-center gap-[14px]">
            <TextLink onClick={onSkip}>Skip refinements</TextLink>
            <PrimaryButton onClick={onNext}>Refine matches</PrimaryButton>
          </span>
        </FooterRow>
      </ContentColumn>

      <LivePanel
        count={counts?.total ?? null}
        progress={counts ? Math.min(100, Math.round(counts.total / 2.4)) : 0}
        delta={delta}
        health={
          counts ? (
            <>
              {delta !== null && delta > 0
                ? 'That opened it up. '
                : delta !== null && delta < 0
                  ? 'That narrowed it. '
                  : ''}
              Refining next will bring this down.
            </>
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
        {value.industries.length > 0 ? (
          <p className="mt-[18px] text-[12.5px] leading-[1.5] text-[var(--wv-muted)]">
            {value.industries.length === 1
              ? 'That industry moves'
              : 'Those industries move'}{' '}
            matching roles up your list rather than hiding the rest.
          </p>
        ) : null}
      </LivePanel>

      <LiveBar
        count={counts?.total ?? null}
        summary={
          counts ? (
            <>
              matches
              <br />
              {counts.remote} remote{counts.strong === null ? '' : ` · ${counts.strong} strong`}
            </>
          ) : (
            'Counting…'
          )
        }
        actions={
          <>
            <GhostButton onClick={onBack}>Back</GhostButton>
            <PrimaryButton className="flex-1" onClick={onNext}>
              Refine matches
            </PrimaryButton>
          </>
        }
      />
    </OnboardingCard>
  );
}

/**
 * Counts for this screen, plus the change since the last answer.
 *
 * The delta is measured against the previous settled count, not against the
 * screen's opening value, so it always describes the edit the user just made.
 */
function useTasteCounts(
  value: TasteValue,
  titles: string[],
  locations: string[],
  seniority: string[],
  signal: ResumeSignal | null,
) {
  const [counts, setCounts] = useState<MatchCounts | null>(null);
  const [delta, setDelta] = useState<number | null>(null);
  const previous = useRef<number | null>(null);
  const requestId = useRef(0);

  const key = JSON.stringify(value);

  useEffect(() => {
    const id = ++requestId.current;
    const timer = setTimeout(() => {
      getPanelData(
        {
          titles,
          locations: concreteLocations(locations),
          seniority,
          industries: value.industries,
          // The one control on this screen that genuinely filters.
          remoteModes: value.workModes,
          dealbreakers: [],
          salaryFloor: null,
          hideUnlisted: false,
          target: null,
        },
        signal,
      ).then((data) => {
        if (id !== requestId.current) return;
        if (!data.counts) return; // hold the last good number

        const prior = previous.current;
        previous.current = data.counts.total;
        setCounts(data.counts);
        // No delta on the first load — there is nothing to have changed from.
        setDelta(prior === null ? null : data.counts.total - prior);
      });
    }, COUNT_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [key, titles, locations, seniority, signal, value.workModes, value.industries]);

  return { counts, delta };
}

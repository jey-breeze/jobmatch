'use client';

import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { DEALBREAKERS } from '@/lib/types';
import { concreteLocations, type MatchCounts } from '@/lib/onboarding/counts';
import type { ResumeSignal } from '@/lib/types';
import {
  SLIDER_MAX,
  SLIDER_MIN,
  SLIDER_STEP,
  barPercent,
  clampFloor,
  healthLine,
  receiptLine,
  targetNote,
  unlistedShareLabel,
  type RefineState,
  type UnlistedPay,
} from '@/lib/onboarding/refine';
import { getPanelData } from '../flow-actions';
import { LiveBar, LivePanel } from '../LivePanel';
import { GroupLabel } from '../components/Chip';
import { StepDiamonds } from '../components/StepDiamonds';
import {
  ContentColumn,
  FooterRow,
  GhostButton,
  OnboardingCard,
  PrimaryButton,
  ScreenBody,
  ScreenTitle,
} from '../components/chrome';

/**
 * Screen 06 — Refine. The one screen with real logic.
 *
 * The distinction the whole screen is built around: the salary slider RANKS
 * and can never empty the list, while the hard floor FILTERS. They therefore
 * get very different visual weight — a big accent numeral and a 24px thumb for
 * the target, a quiet native checkbox for the floor — and the receipt states
 * in plain English which one is doing what.
 *
 * Company stage is absent by decision: `jobs` carries no stage or size field
 * and nothing in the pipeline supplies one, so those chips could only ever be
 * a control that doesn't move the number.
 */

const COUNT_DEBOUNCE_MS = 250;

const UNLISTED_OPTIONS: { value: UnlistedPay; label: string }[] = [
  { value: 'flag', label: 'Show them, flagged' },
  { value: 'lower', label: 'Rank them lower' },
  { value: 'hide', label: 'Hide them' },
];

const DEALBREAKER_LABELS: Record<string, string> = {
  travel: 'Heavy travel',
  on_call: 'On-call rotation',
  onsite_required: 'Onsite required',
  no_sponsorship: 'No visa sponsorship',
  contract_only: 'Contract only',
  security_clearance: 'Security clearance',
  unpaid_equity_only: 'Equity-only pay',
};

export function RefineScreen({
  signal,
  titles,
  locations,
  seniority,
  industries,
  workModes,
  value,
  onChange,
  onBack,
  onNext,
}: {
  signal: ResumeSignal | null;
  titles: string[];
  locations: string[];
  seniority: string[];
  industries: string[];
  workModes: string[];
  value: RefineState;
  onChange: (next: RefineState) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const { counts } = useRefineCounts(value, titles, locations, seniority, industries, workModes, signal);
  const receipt = receiptLine(value);

  // Deliberately null, not 0, until a count lands. Rendering 0 would make the
  // tiles assert "nothing clears your target" and the note say "almost nothing
  // in your list posts this" — claims about data we haven't fetched yet.
  const atTarget = counts?.atTarget ?? null;
  const unlisted = counts?.unlisted ?? null;
  const shareLabel = counts ? unlistedShareLabel(counts.unlisted, counts.total) : null;

  function set<K extends keyof RefineState>(key: K, next: RefineState[K]) {
    onChange({ ...value, [key]: next });
  }

  function toggleDealbreaker(key: string) {
    set(
      'dealbreakers',
      value.dealbreakers.includes(key)
        ? value.dealbreakers.filter((d) => d !== key)
        : [...value.dealbreakers, key],
    );
  }

  return (
    <OnboardingCard>
      <ContentColumn>
        <StepDiamonds step={5} label="Step 5 of 6 · all optional" />

        <div className="wv-enter">
          <ScreenTitle>Want to tighten the list?</ScreenTitle>
          <ScreenBody>
            Nothing here can empty your results. Watch the panel as you go.
          </ScreenBody>
        </div>

        {/* ---------------------------------------------------------- salary */}
        <div className="mt-5 rounded-[14px] bg-[var(--wv-accent-soft)] px-5 pb-4 pt-5">
          <div className="flex flex-wrap items-baseline gap-[10px]">
            <span className="text-[15px] font-bold text-[var(--wv-ink)]">
              What are you aiming for?
            </span>
            <span className="text-[13px] text-[var(--wv-muted)]">
              Ranks your list — never hides a job.
            </span>
          </div>

          <div className="mb-3 mt-[14px] flex flex-wrap items-baseline gap-[10px]">
            <span className="text-[40px] font-normal leading-none text-[var(--wv-accent-strong)] tabular-nums">
              ${value.target}k
            </span>
            <span className="text-[13.5px] text-[var(--wv-muted)]">
              target ·{' '}
              {counts
                ? `Of ${counts.total.toLocaleString()} matches, ${counts.disclosed.toLocaleString()} post a number.`
                : 'counting…'}
            </span>
          </div>

          <input
            type="range"
            className="wv-range"
            min={SLIDER_MIN}
            max={SLIDER_MAX}
            step={SLIDER_STEP}
            value={value.target}
            onChange={(e) => set('target', Number(e.target.value))}
            aria-label="Target salary in thousands of dollars"
          />
          <div className="mt-1.5 flex justify-between text-[11.5px] text-[var(--wv-muted)]">
            <span>${SLIDER_MIN}k</span>
            <span>${(SLIDER_MIN + SLIDER_MAX) / 2}k</span>
            <span>${SLIDER_MAX}k+</span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-[10px]">
            <CountTile
              value={atTarget}
              tone="accent"
              label={`of your matches post $${value.target}k or more`}
            />
            <CountTile value={unlisted} tone="muted" label="don't post pay at all" />
          </div>

          <div className="mt-3 text-[13px] leading-[1.5] text-[var(--wv-muted)]">
            {atTarget === null ? 'Counting how many clear that…' : targetNote(atTarget)}
          </div>

          {/* The floor is the ONLY pay control that filters, and it is
              deliberately lighter than the slider above it. */}
          <label
            className="mt-[14px] flex flex-wrap items-center gap-[9px] pt-[13px] text-[13.5px] font-medium text-[var(--wv-muted)]"
            style={{ borderTop: '1px solid rgba(42,35,32,.12)' }}
          >
            <input
              type="checkbox"
              checked={value.floorOn}
              onChange={(e) => set('floorOn', e.target.checked)}
              className="h-4 w-4 cursor-pointer"
              style={{ accentColor: 'var(--wv-accent-strong)' }}
            />
            Hard floor — rule out anything under $
            <input
              type="number"
              min={0}
              max={400}
              step={5}
              value={value.floor}
              onChange={(e) => set('floor', clampFloor(Number(e.target.value)))}
              aria-label="Hard salary floor in thousands"
              className="w-[62px] rounded-lg bg-[var(--wv-surface)] px-1.5 py-1 text-center text-[var(--wv-ink)] outline-none focus:border-[var(--wv-accent-strong)]"
              style={{ border: '1px solid rgba(42,35,32,.2)' }}
            />
            k
          </label>

          <p
            className="mt-3 rounded-[9px] bg-[var(--wv-surface)] px-3 py-[9px] font-mono text-[12.5px] leading-[1.5] text-[#4a403a]"
            style={{ border: '1px solid rgba(42,35,32,.12)' }}
          >
            {receipt}
          </p>
        </div>

        {/* --------------------------------------------------- unlisted pay */}
        <div className="mt-[26px] flex flex-wrap items-baseline gap-[10px]">
          <span className="text-[13.5px] font-bold text-[var(--wv-ink)]">
            Jobs that don&rsquo;t post a salary
          </span>
          {shareLabel ? (
            <span className="text-[13px] text-[var(--wv-muted)]">{shareLabel}</span>
          ) : null}
        </div>
        <div
          className="mt-[9px] flex flex-col gap-1 rounded-[11px] p-1 sm:flex-row"
          style={{ background: 'rgba(42,35,32,.07)' }}
          role="radiogroup"
          aria-label="Jobs that don't post a salary"
        >
          {UNLISTED_OPTIONS.map((option) => {
            const on = value.unlisted === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => set('unlisted', option.value)}
                className={cx(
                  'flex-1 rounded-[9px] px-3 py-2.5 text-center text-[13.5px] transition-colors duration-150',
                  on
                    ? 'bg-[var(--wv-surface)] font-bold text-[var(--wv-ink)]'
                    : 'font-medium text-[rgba(42,35,32,.6)]',
                )}
                style={on ? { boxShadow: '0 1px 4px rgba(42,35,32,.14)' } : undefined}
              >
                {option.label}
              </button>
            );
          })}
        </div>

        {/* --------------------------------------------------- deal-breakers */}
        <div className="mt-6 flex flex-wrap items-baseline gap-[10px]">
          <GroupLabel className="mb-0">Deal-breakers</GroupLabel>
          <span className="text-[13px] text-[var(--wv-muted)]">
            These do rule a job out, however good the fit.
          </span>
        </div>
        <div className="mt-[9px] grid grid-cols-1 gap-2 sm:grid-cols-2">
          {DEALBREAKERS.map((key) => {
            const on = value.dealbreakers.includes(key);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() => toggleDealbreaker(key)}
                className={cx(
                  'rounded-[11px] px-[15px] py-[13px] text-left text-[14.5px] font-medium transition-colors duration-150',
                  on
                    ? 'bg-[var(--wv-accent-strong)] text-white'
                    : 'bg-[var(--wv-surface)] text-[var(--wv-ink)] hover:border-[var(--wv-accent-strong)]',
                )}
                style={{
                  border: `1px solid ${on ? 'var(--wv-accent-strong)' : 'rgba(42,35,32,.18)'}`,
                }}
              >
                {DEALBREAKER_LABELS[key] ?? key}
              </button>
            );
          })}
        </div>

        <FooterRow>
          <GhostButton onClick={onBack}>Back</GhostButton>
          <PrimaryButton className="ml-auto" onClick={onNext}>
            See my matches
          </PrimaryButton>
        </FooterRow>
      </ContentColumn>

      <LivePanel
        count={counts?.total ?? null}
        progress={counts ? barPercent(counts.total) : 0}
        health={counts ? healthLine(counts.total) : 'Counting your matches…'}
        stats={[
          { label: 'Remote', value: counts?.remote ?? null },
          { label: 'Post pay', value: counts?.disclosed ?? null },
          { label: `post $${value.target}k or more`, value: counts?.atTarget ?? null },
          { label: 'Strong fits', value: counts?.strong ?? null },
          { label: 'Deal-breakers on', value: value.dealbreakers.length },
        ]}
      >
        <p className="mt-[18px] rounded-[11px] bg-[var(--wv-accent-soft)] p-3 font-mono text-[12px] leading-[1.55] text-[#7a4a30]">
          {receipt}
        </p>
      </LivePanel>

      <LiveBar
        count={counts?.total ?? null}
        summary={
          counts ? (
            <>
              matches
              <br />
              {counts.atTarget} at your target
            </>
          ) : (
            'Counting…'
          )
        }
        actions={
          <>
            <GhostButton onClick={onBack}>Back</GhostButton>
            <PrimaryButton className="flex-1" onClick={onNext}>
              See my matches
            </PrimaryButton>
          </>
        }
      />
    </OnboardingCard>
  );
}

function CountTile({
  value,
  label,
  tone,
}: {
  /** Null while counting — renders an em-dash rather than a misleading 0. */
  value: number | null;
  label: string;
  tone: 'accent' | 'muted';
}) {
  return (
    <div
      className="rounded-xl bg-[var(--wv-surface)] px-[14px] py-3"
      style={{ border: '1px solid rgba(42,35,32,.12)' }}
    >
      <div
        className="text-[30px] font-normal leading-[1.05] tabular-nums"
        style={{ color: tone === 'accent' ? 'var(--wv-accent-strong)' : 'var(--wv-muted)' }}
      >
        {value === null ? '—' : value.toLocaleString()}
      </div>
      <div className="mt-0.5 text-[12.5px] leading-[1.35] text-[var(--wv-muted)]">{label}</div>
    </div>
  );
}

/**
 * Counts for the refine controls.
 *
 * `target` is passed so the panel can report how many matches clear it, but it
 * is never part of the filter — the RPC counts it as a `filter (where ...)`
 * aggregate, not a WHERE clause, which is what keeps the slider from ever
 * emptying the list.
 */
function useRefineCounts(
  value: RefineState,
  titles: string[],
  locations: string[],
  seniority: string[],
  industries: string[],
  workModes: string[],
  signal: ResumeSignal | null,
) {
  const [counts, setCounts] = useState<MatchCounts | null>(null);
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
          industries,
          remoteModes: workModes,
          dealbreakers: value.dealbreakers,
          salaryFloor: value.floorOn ? value.floor * 1000 : null,
          hideUnlisted: value.unlisted === 'hide',
          target: value.target * 1000,
        },
        signal,
      ).then((data) => {
        if (id !== requestId.current) return;
        if (data.counts) setCounts(data.counts);
      });
    }, COUNT_DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [key, titles, locations, seniority, industries, workModes, signal, value]);

  return { counts };
}

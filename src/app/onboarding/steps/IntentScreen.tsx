'use client';

import { cx } from '@/components/ui';
import type { MatchCounts } from '@/lib/onboarding/counts';
import { LiveBar, LivePanel } from '../LivePanel';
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
 * Screen 04 — Intent. "Where are you in this search?"
 *
 * The only screen whose answer changes nothing about which jobs match. It
 * decides what the app DOES with the list — digest, tracker, prep notes,
 * fast-apply — so the panel deliberately holds the same count and says so,
 * rather than appearing frozen or broken.
 *
 * Single-select, unlike the chip screens either side of it.
 */

export const INTENTS = [
  {
    value: 'looking',
    label: 'Just looking',
    description: 'A weekly digest, nothing else',
    panel: 'a weekly digest and nothing else',
  },
  {
    value: 'applying',
    label: 'Actively applying',
    description: 'Tracker + tailored resumes',
    panel: 'the tracker and one-click drafts',
  },
  {
    value: 'interviewing',
    label: 'Interviewing',
    description: 'Prep notes and follow-up reminders',
    panel: 'prep notes and follow-up reminders',
  },
  {
    value: 'urgent',
    label: 'I need something soon',
    description: 'Fast-apply with drafted cover letters',
    panel: 'fast-apply with drafted cover letters',
  },
] as const;

export type IntentValue = (typeof INTENTS)[number]['value'];

export function IntentScreen({
  value,
  counts,
  onChange,
  onBack,
  onNext,
}: {
  value: IntentValue;
  /** Carried from the previous screen — intent never changes the count. */
  counts: MatchCounts | null;
  onChange: (next: IntentValue) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const chosen = INTENTS.find((i) => i.value === value) ?? INTENTS[1];

  return (
    <OnboardingCard>
      <ContentColumn>
        <StepDiamonds step={3} label="Step 3 of 6" />

        <div className="wv-enter">
          <ScreenTitle>Where are you in this search?</ScreenTitle>
          <ScreenBody>
            This decides what your home screen does for you. Change it any time.
          </ScreenBody>
        </div>

        <div className="mt-5 flex flex-col gap-[9px]" role="radiogroup" aria-label="Search intent">
          {INTENTS.map((intent) => (
            <IntentRow
              key={intent.value}
              label={intent.label}
              description={intent.description}
              selected={intent.value === value}
              onSelect={() => onChange(intent.value)}
            />
          ))}
        </div>

        <FooterRow>
          <GhostButton onClick={onBack}>Back</GhostButton>
          <PrimaryButton className="ml-auto" onClick={onNext}>
            Next
          </PrimaryButton>
        </FooterRow>
      </ContentColumn>

      <LivePanel
        count={counts?.total ?? null}
        progress={counts ? Math.min(100, Math.round(counts.total / 2.4)) : 0}
        health={
          <>
            Intent doesn&rsquo;t change your list — it changes what we do with it.{' '}
            <b className="font-bold text-[var(--wv-ink)]">{chosen.label}</b> turns on {chosen.panel}.
          </>
        }
      />

      <LiveBar
        count={counts?.total ?? null}
        summary={
          <>
            matches
            <br />
            unchanged by this step
          </>
        }
        actions={
          <>
            <GhostButton onClick={onBack}>Back</GhostButton>
            <PrimaryButton className="flex-1" onClick={onNext}>
              Next
            </PrimaryButton>
          </>
        }
      />
    </OnboardingCard>
  );
}

function IntentRow({
  label,
  description,
  selected,
  onSelect,
}: {
  label: string;
  description: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cx(
        'flex flex-col gap-1 rounded-[13px] px-[18px] py-4 text-left transition-colors duration-150',
        'sm:flex-row sm:items-center sm:gap-[14px]',
        selected
          ? 'bg-[var(--wv-accent-strong)]'
          : 'bg-[var(--wv-surface)] hover:border-[var(--wv-accent-strong)]',
      )}
      style={{
        border: `1px solid ${selected ? 'var(--wv-accent-strong)' : 'rgba(42,35,32,.16)'}`,
      }}
    >
      <span className="flex items-center gap-[14px]">
        {selected ? <FilledDiamond /> : <HairlineDiamond />}
        <span className="text-[15px] font-bold" style={{ color: selected ? '#fff' : 'var(--wv-ink)' }}>
          {label}
        </span>
      </span>
      <span
        className="pl-[25px] text-[13.5px] sm:ml-auto sm:pl-0 sm:text-right"
        style={{ color: selected ? 'rgba(255,255,255,.85)' : 'var(--wv-muted)' }}
      >
        {description}
      </span>
    </button>
  );
}

function FilledDiamond() {
  return (
    <svg width="13" height="13" viewBox="0 0 120 120" aria-hidden="true" className="shrink-0">
      <g transform="rotate(45 60 60)">
        <rect x="30" y="30" width="60" height="60" rx="14" fill="#fff" />
      </g>
    </svg>
  );
}

function HairlineDiamond() {
  return (
    <span
      aria-hidden="true"
      className="h-[11px] w-[11px] shrink-0 rotate-45"
      style={{ border: '1.5px solid rgba(42,35,32,.3)' }}
    />
  );
}

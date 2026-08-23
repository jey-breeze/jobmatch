'use client';

import { useState, useTransition } from 'react';
import { Alert, cx } from '@/components/ui';
import { ZoneBubble } from '@/components/ZoneBubble';
import { Chipbox } from '@/components/form/Chipbox';
import { ToggleChip } from '@/components/form/ToggleChip';
import { SaveBar } from '@/components/form/SaveBar';
import {
  COMPANY_SIZES,
  COMPANY_SIZE_LABELS,
  DEALBREAKERS,
  DEALBREAKER_LABELS,
  REMOTE_MODES,
  REMOTE_MODE_LABELS,
  SENIORITY_LABELS,
  SENIORITY_LEVELS,
  type CompanySize,
  type Dealbreaker,
  type Profile,
  type RemoteMode,
  type SeniorityLevel,
} from '@/lib/types';
import { saveProfile } from './actions';

/**
 * What the user is looking for. Distinct from the Resume tab, which is what
 * they have done — the two are easy to confuse and each hint says so.
 *
 * Every field here feeds the feature vector directly, which is why saving
 * rescores. Target titles carry the heaviest weight in the model.
 */
export function ProfileForm({ profile }: { profile: Profile }) {
  const initial = {
    full_name: profile.full_name ?? '',
    target_titles: profile.target_titles,
    seniority: profile.seniority,
    industries: profile.industries,
    locations: profile.locations,
    remote_modes: profile.remote_modes,
    min_salary: profile.min_salary,
    salary_currency: profile.salary_currency,
    company_sizes: profile.company_sizes,
    dealbreakers: profile.dealbreakers,
  };

  const [draft, setDraft] = useState(initial);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);

  function set<K extends keyof typeof initial>(key: K, value: (typeof initial)[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
    setMessage(null);
  }

  /** Adds or removes one value from a fixed-vocabulary list. */
  function toggle<T extends string>(key: keyof typeof initial, list: readonly T[], value: T) {
    const next = list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
    set(key, next as (typeof initial)[typeof key]);
  }

  function save() {
    setMessage(null);
    startTransition(async () => {
      const res = await saveProfile(draft);
      if (res.error) {
        setMessage({ tone: 'error', text: res.error });
        return;
      }
      setMessage({
        tone: 'success',
        text: `Saved. Rescored ${res.rescored.toLocaleString()} ${res.rescored === 1 ? 'match' : 'matches'}.`,
      });
    });
  }

  return (
    <div className="space-y-3.5 pb-24">
      <ZoneBubble label="What you're hunting for">
        <FieldCard
          label="Target titles"
          hint="What you're hunting for — the titles you've held live in Resume"
        >
          <Chipbox
            values={draft.target_titles}
            max={20}
            ariaLabel="Add a target title"
            hint="the heaviest signal in your score"
            onChange={(v: string[]) => set('target_titles', v)}
          />
        </FieldCard>

        <FieldCard label="Seniority levels you're open to">
          <ChipRow>
            {SENIORITY_LEVELS.map((level) => (
              <ToggleChip
                key={level}
                label={SENIORITY_LABELS[level]}
                pressed={draft.seniority.includes(level)}
                onToggle={() => toggle<SeniorityLevel>('seniority', draft.seniority, level)}
              />
            ))}
          </ChipRow>
        </FieldCard>

        <FieldCard label="Industries">
          <Chipbox
            values={draft.industries}
            max={20}
            ariaLabel="Add an industry"
            hint="sectors you'd work in"
            onChange={(v: string[]) => set('industries', v)}
          />
        </FieldCard>
      </ZoneBubble>

      <ZoneBubble label="Where and how">
        <FieldCard label="Locations">
          <Chipbox
            values={draft.locations}
            max={20}
            ariaLabel="Add a location"
            hint="cities or regions you'd consider"
            onChange={(v: string[]) => set('locations', v)}
          />
        </FieldCard>

        <FieldCard label="Remote modes">
          <ChipRow>
            {REMOTE_MODES.map((mode) => (
              <ToggleChip
                key={mode}
                label={REMOTE_MODE_LABELS[mode]}
                pressed={draft.remote_modes.includes(mode)}
                onToggle={() => toggle<RemoteMode>('remote_modes', draft.remote_modes, mode)}
              />
            ))}
          </ChipRow>
        </FieldCard>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <FieldCard label="Minimum salary">
            <input
              type="number"
              min={0}
              step={1000}
              value={draft.min_salary ?? ''}
              onChange={(e) =>
                set('min_salary', e.target.value === '' ? null : Number(e.target.value))
              }
              className={inputClass}
            />
          </FieldCard>
          <FieldCard label="Currency">
            <input
              type="text"
              maxLength={3}
              value={draft.salary_currency}
              onChange={(e) => set('salary_currency', e.target.value.toUpperCase())}
              className={cx(inputClass, 'uppercase')}
            />
          </FieldCard>
        </div>
      </ZoneBubble>

      <ZoneBubble label="Companies and deal-breakers">
        <FieldCard label="Company sizes" hint="None selected = open to all sizes">
          <ChipRow>
            {COMPANY_SIZES.map((size) => (
              <ToggleChip
                key={size}
                label={COMPANY_SIZE_LABELS[size]}
                pressed={draft.company_sizes.includes(size)}
                onToggle={() => toggle<CompanySize>('company_sizes', draft.company_sizes, size)}
              />
            ))}
          </ChipRow>
        </FieldCard>

        <FieldCard label="Deal-breakers" hint="Jobs flagging these are heavily penalized in scoring">
          <ChipRow>
            {DEALBREAKERS.map((flag) => (
              <ToggleChip
                key={flag}
                label={DEALBREAKER_LABELS[flag]}
                tone="danger"
                pressed={draft.dealbreakers.includes(flag)}
                onToggle={() => toggle<Dealbreaker>('dealbreakers', draft.dealbreakers, flag)}
              />
            ))}
          </ChipRow>
        </FieldCard>
      </ZoneBubble>

      <ZoneBubble label="Account" quiet>
        <FieldCard label="Full name">
          <input
            type="text"
            value={draft.full_name}
            onChange={(e) => set('full_name', e.target.value)}
            className={inputClass}
          />
        </FieldCard>
      </ZoneBubble>

      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}

      <SaveBar
        visible={dirty}
        pending={isPending}
        onDiscard={() => {
          setDraft(initial);
          setMessage(null);
        }}
        onSave={save}
      />
    </div>
  );
}

const inputClass =
  'w-full rounded-[9px] border border-border bg-surface px-2.5 py-1.5 text-sm outline-none transition focus:border-accent';

function ChipRow({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap gap-1.5">{children}</div>;
}

function FieldCard({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-[11px] border border-border bg-surface px-[15px] py-[13px] shadow-[0_1px_2px_rgba(60,40,20,.05)]">
      <p className="m-0 mb-[7px] text-[13px] font-semibold">{label}</p>
      {children}
      {hint ? <p className="m-0 mt-[7px] text-[11.5px] text-muted">{hint}</p> : null}
    </div>
  );
}

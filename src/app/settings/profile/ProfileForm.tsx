'use client';

import { useActionState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import {
  COMPANY_SIZES,
  DEALBREAKERS,
  REMOTE_MODES,
  SENIORITY_LEVELS,
  type Profile,
} from '@/lib/types';
import { updateProfile } from './actions';
import { initialProfileFormState } from './form-state';

const LABELS: Record<string, string> = {
  intern: 'Intern',
  junior: 'Junior',
  mid: 'Mid',
  senior: 'Senior',
  staff: 'Staff',
  principal: 'Principal',
  director: 'Director',
  vp: 'VP',
  exec: 'Executive',
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'Onsite',
  seed: 'Seed',
  early: 'Early stage',
  growth: 'Growth',
  midmarket: 'Mid-market',
  large: 'Large',
  enterprise: 'Enterprise',
  travel: 'Travel required',
  on_call: 'On-call',
  onsite_required: 'Onsite required',
  no_sponsorship: 'No visa sponsorship',
  contract_only: 'Contract only',
  security_clearance: 'Security clearance',
  unpaid_equity_only: 'Unpaid / equity-only',
};

function CheckboxGroup({
  name,
  options,
  defaults,
  tone = 'accent',
}: {
  name: string;
  options: readonly string[];
  defaults: readonly string[];
  /** Deal-breakers are penalties, so they highlight in danger rather than accent. */
  tone?: 'accent' | 'danger';
}) {
  const checkedRing =
    tone === 'danger'
      ? 'has-[:checked]:border-danger has-[:checked]:bg-danger/10 has-[:checked]:text-danger'
      : 'has-[:checked]:border-accent has-[:checked]:bg-accent/10';
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((opt) => (
        <label
          key={opt}
          className={`flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-sm transition ${checkedRing}`}
        >
          <input
            type="checkbox"
            name={name}
            value={opt}
            defaultChecked={defaults.includes(opt)}
            className={tone === 'danger' ? 'accent-[var(--danger)]' : 'accent-accent'}
          />
          {LABELS[opt] ?? opt}
        </label>
      ))}
    </div>
  );
}

export function ProfileForm({ profile }: { profile: Profile }) {
  const [state, formAction, pending] = useActionState(updateProfile, initialProfileFormState);

  return (
    <form action={formAction} className="space-y-1">
      <Field label="Full name">
        <Input name="full_name" defaultValue={profile.full_name ?? ''} />
      </Field>

      <Field label="Target titles" help="Comma-separated, e.g. Product Manager, Senior PM">
        <Input name="target_titles" defaultValue={profile.target_titles.join(', ')} />
      </Field>

      <Field label="Seniority levels you're open to">
        <CheckboxGroup name="seniority" options={SENIORITY_LEVELS} defaults={profile.seniority} />
      </Field>

      <Field label="Industries" help="Comma-separated, e.g. Software, Healthcare">
        <Input name="industries" defaultValue={profile.industries.join(', ')} />
      </Field>

      <Field label="Locations" help="Comma-separated cities/regions you'd consider">
        <Input name="locations" defaultValue={profile.locations.join(', ')} />
      </Field>

      <Field label="Remote modes">
        <CheckboxGroup name="remote_modes" options={REMOTE_MODES} defaults={profile.remote_modes} />
      </Field>

      <div className="mb-4 grid grid-cols-2 gap-3">
        <Field label="Minimum salary">
          <Input
            name="min_salary"
            type="number"
            min={0}
            step={1000}
            defaultValue={profile.min_salary ?? ''}
          />
        </Field>
        <Field label="Currency">
          <Input name="salary_currency" defaultValue={profile.salary_currency} maxLength={3} />
        </Field>
      </div>

      <Field label="Company sizes">
        <CheckboxGroup
          name="company_sizes"
          options={COMPANY_SIZES}
          defaults={profile.company_sizes}
        />
      </Field>

      <Field label="Deal-breakers" help="Jobs flagging these are heavily penalized in scoring">
        <CheckboxGroup
          name="dealbreakers"
          options={DEALBREAKERS}
          defaults={profile.dealbreakers}
          tone="danger"
        />
      </Field>

      {state.error ? (
        <div className="mb-4">
          <Alert tone="error">{state.error}</Alert>
        </div>
      ) : null}
      {state.notice ? (
        <div className="mb-4">
          <Alert tone="success">{state.notice}</Alert>
        </div>
      ) : null}

      <Button type="submit" disabled={pending}>
        {pending ? 'Saving…' : 'Save profile'}
      </Button>
    </form>
  );
}

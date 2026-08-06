'use client';

import { Field } from '@/components/ui';
import { SENIORITY_LEVELS, type SeniorityLevel } from '@/lib/types';
import { ChipInput, MultiSelectPills } from '../components';
import type { TitlesStepValue } from '../schema';

export interface TitlesStepProps {
  value: TitlesStepValue;
  onChange: (value: TitlesStepValue) => void;
}

/** Step 1: target job titles (free text) + seniority levels (fixed enum). */
export function TitlesStep({ value, onChange }: TitlesStepProps) {
  return (
    <div>
      <Field label="Target job titles" help="Add a few titles you'd apply to. Press Enter to add each one.">
        <ChipInput
          values={value.target_titles}
          onChange={(target_titles) => onChange({ ...value, target_titles })}
          placeholder="e.g. Staff Software Engineer"
        />
      </Field>
      <Field label="Seniority level" help="Select every level you'd consider.">
        <MultiSelectPills<SeniorityLevel>
          options={SENIORITY_LEVELS}
          values={value.seniority}
          onChange={(seniority) => onChange({ ...value, seniority })}
        />
      </Field>
    </div>
  );
}

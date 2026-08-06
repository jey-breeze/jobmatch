'use client';

import { Field } from '@/components/ui';
import { DEALBREAKERS, type Dealbreaker } from '@/lib/types';
import { MultiSelectPills } from '../components';
import type { DealbreakersStepValue } from '../schema';

export interface DealbreakersStepProps {
  value: DealbreakersStepValue;
  onChange: (value: DealbreakersStepValue) => void;
}

/** Step 6: deal-breakers — job attributes that should exclude a match outright. */
export function DealbreakersStep({ value, onChange }: DealbreakersStepProps) {
  return (
    <Field label="Deal-breakers" help="Select anything that should rule a job out, regardless of fit.">
      <MultiSelectPills<Dealbreaker>
        options={DEALBREAKERS}
        values={value.dealbreakers}
        onChange={(dealbreakers) => onChange({ dealbreakers })}
      />
    </Field>
  );
}

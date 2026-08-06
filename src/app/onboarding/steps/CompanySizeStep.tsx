'use client';

import { Field } from '@/components/ui';
import { COMPANY_SIZES, type CompanySize } from '@/lib/types';
import { MultiSelectPills } from '../components';
import type { CompanySizeStepValue } from '../schema';

export interface CompanySizeStepProps {
  value: CompanySizeStepValue;
  onChange: (value: CompanySizeStepValue) => void;
}

/** Step 5: company size / stage preference. */
export function CompanySizeStep({ value, onChange }: CompanySizeStepProps) {
  return (
    <Field label="Company size / stage" help="Select every size you'd be open to.">
      <MultiSelectPills<CompanySize>
        options={COMPANY_SIZES}
        values={value.company_sizes}
        onChange={(company_sizes) => onChange({ company_sizes })}
      />
    </Field>
  );
}

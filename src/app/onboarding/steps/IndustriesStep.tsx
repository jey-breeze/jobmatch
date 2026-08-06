'use client';

import { Field, cx } from '@/components/ui';
import { COMMON_INDUSTRIES } from '@/lib/resume/skills';
import { ChipInput } from '../components';
import type { IndustriesStepValue } from '../schema';

export interface IndustriesStepProps {
  value: IndustriesStepValue;
  onChange: (value: IndustriesStepValue) => void;
}

/** Step 2: industries — a quick-pick list of common ones, plus free text. */
export function IndustriesStep({ value, onChange }: IndustriesStepProps) {
  function togglePreset(industry: string) {
    const has = value.industries.includes(industry);
    onChange({
      industries: has
        ? value.industries.filter((i) => i !== industry)
        : [...value.industries, industry],
    });
  }

  return (
    <Field label="Industries" help="Pick common industries or add your own below.">
      <div className="mb-3 flex flex-wrap gap-2">
        {COMMON_INDUSTRIES.map((industry) => {
          const active = value.industries.includes(industry);
          return (
            <button
              key={industry}
              type="button"
              onClick={() => togglePreset(industry)}
              aria-pressed={active}
              className={cx(
                'rounded-full border px-3 py-1.5 text-xs font-medium transition',
                active
                  ? 'border-accent bg-accent text-accent-fg'
                  : 'border-border bg-surface hover:bg-background',
              )}
            >
              {industry}
            </button>
          );
        })}
      </div>
      <ChipInput
        values={value.industries}
        onChange={(industries) => onChange({ industries })}
        placeholder="Add another industry"
      />
    </Field>
  );
}

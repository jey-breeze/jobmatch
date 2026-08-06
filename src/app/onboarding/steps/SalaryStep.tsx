'use client';

import { Field, Input } from '@/components/ui';
import type { SalaryStepValue } from '../schema';

const COMMON_CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'CHF', 'JPY', 'INR'] as const;

export interface SalaryStepProps {
  value: SalaryStepValue;
  onChange: (value: SalaryStepValue) => void;
}

/** Step 4: minimum acceptable salary + currency. */
export function SalaryStep({ value, onChange }: SalaryStepProps) {
  return (
    <div className="flex gap-3">
      <div className="flex-1">
        <Field label="Minimum acceptable salary" help="Leave blank if you're flexible.">
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            step={1000}
            value={value.min_salary ?? ''}
            onChange={(e) => {
              const raw = e.target.value;
              const parsed = raw === '' ? null : Number.parseInt(raw, 10);
              onChange({ ...value, min_salary: parsed === null || Number.isNaN(parsed) ? null : parsed });
            }}
            placeholder="e.g. 140000"
          />
        </Field>
      </div>
      <div className="w-28">
        <Field label="Currency">
          <select
            className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent"
            value={value.salary_currency}
            onChange={(e) => onChange({ ...value, salary_currency: e.target.value })}
          >
            {(value.salary_currency && !COMMON_CURRENCIES.includes(value.salary_currency as (typeof COMMON_CURRENCIES)[number])
              ? [value.salary_currency, ...COMMON_CURRENCIES]
              : COMMON_CURRENCIES
            ).map((code) => (
              <option key={code} value={code}>
                {code}
              </option>
            ))}
          </select>
        </Field>
      </div>
    </div>
  );
}

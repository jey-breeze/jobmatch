'use client';

/**
 * Small reusable input widgets for the onboarding steps / Settings profile
 * form. Presentational only, built on the primitives in `@/components/ui`
 * (which we don't edit) plus local Tailwind classes using the same design
 * tokens (bg-surface, border-border, bg-accent, text-muted, ...).
 */
import { useState, type KeyboardEvent } from 'react';
import { Input, cx } from '@/components/ui';

export function formatOptionLabel(value: string): string {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

interface ChipInputProps {
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  maxItems?: number;
}

/** Free-text tag input: type a value, press Enter or comma to add it as a chip. */
export function ChipInput({ values, onChange, placeholder, maxItems = 25 }: ChipInputProps) {
  const [draft, setDraft] = useState('');

  function commit() {
    const trimmed = draft.trim();
    setDraft('');
    if (!trimmed) return;
    if (values.some((v) => v.toLowerCase() === trimmed.toLowerCase())) return;
    if (values.length >= maxItems) return;
    onChange([...values, trimmed]);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Backspace' && draft === '' && values.length > 0) {
      onChange(values.slice(0, -1));
    }
  }

  function remove(value: string) {
    onChange(values.filter((v) => v !== value));
  }

  return (
    <div>
      {values.length > 0 ? (
        <div className="mb-2 flex flex-wrap gap-2">
          {values.map((value) => (
            <span
              key={value}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-xs"
            >
              {value}
              <button
                type="button"
                onClick={() => remove(value)}
                className="text-muted hover:text-foreground"
                aria-label={`Remove ${value}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <Input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={commit}
        placeholder={placeholder}
      />
    </div>
  );
}

interface MultiSelectPillsProps<T extends string> {
  options: readonly T[];
  values: readonly T[];
  onChange: (values: T[]) => void;
  labels?: Partial<Record<T, string>>;
}

/** Toggleable pill group for selecting any number of values from a fixed enum. */
export function MultiSelectPills<T extends string>({
  options,
  values,
  onChange,
  labels,
}: MultiSelectPillsProps<T>) {
  function toggle(option: T) {
    onChange(values.includes(option) ? values.filter((v) => v !== option) : [...values, option]);
  }

  return (
    <div className="flex flex-wrap gap-2">
      {options.map((option) => {
        const active = values.includes(option);
        return (
          <button
            key={option}
            type="button"
            onClick={() => toggle(option)}
            aria-pressed={active}
            className={cx(
              'rounded-full border px-3 py-1.5 text-xs font-medium transition',
              active
                ? 'border-accent bg-accent text-accent-fg'
                : 'border-border bg-surface hover:bg-background',
            )}
          >
            {labels?.[option] ?? formatOptionLabel(option)}
          </button>
        );
      })}
    </div>
  );
}

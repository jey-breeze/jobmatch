'use client';

import { useState } from 'react';
import { cx } from '@/components/ui';
import { Chip } from './Chip';
import { addChip, chipHint, removeChip } from './chip-rules';

/**
 * A capped list of short strings, entered one at a time.
 *
 * The input hides at the cap rather than staying visible and refusing input.
 * A field that accepts keystrokes and silently discards them reads as broken;
 * an absent field with an amber line saying why reads as a rule.
 */
export function Chipbox({
  values,
  max,
  hint,
  placeholder = 'Add one',
  ariaLabel,
  onChange,
}: {
  values: string[];
  max: number;
  /** Tail of the sub-cap hint, after the count. */
  hint: string;
  placeholder?: string;
  ariaLabel: string;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const [rejected, setRejected] = useState<'duplicate' | null>(null);
  const atCap = values.length >= max;
  const { text, tone } = chipHint(values.length, max, hint);

  function commit() {
    const result = addChip(values, draft, max);
    if (result.rejected === 'duplicate') {
      setRejected('duplicate');
      return;
    }
    setRejected(null);
    if (result.rejected === null) {
      onChange(result.values);
      setDraft('');
    }
  }

  return (
    <div>
      <div
        className={cx(
          'flex flex-wrap items-center gap-1.5 rounded-[10px] border border-border bg-background px-2 py-[7px]',
          'transition focus-within:border-accent',
        )}
      >
        {values.map((value, index) => (
          <Chip key={value} label={value} onRemove={() => onChange(removeChip(values, index))} />
        ))}

        {atCap ? null : (
          <input
            type="text"
            value={draft}
            aria-label={ariaLabel}
            placeholder={values.length === 0 ? placeholder : ''}
            onChange={(e) => {
              setDraft(e.target.value);
              setRejected(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                commit();
              }
              // Backspace on an empty draft removes the last chip, which is
              // what every tag input does and what fingers expect.
              if (e.key === 'Backspace' && draft === '' && values.length > 0) {
                onChange(removeChip(values, values.length - 1));
              }
            }}
            onBlur={commit}
            className="min-w-[7rem] flex-1 bg-transparent text-sm outline-none placeholder:text-muted"
          />
        )}
      </div>

      <p
        className={cx(
          'mt-[7px] text-[11.5px]',
          tone === 'warn' ? 'font-medium text-warn-ink' : 'text-muted',
        )}
      >
        {rejected === 'duplicate' ? 'Already in the list.' : text}
      </p>
    </div>
  );
}

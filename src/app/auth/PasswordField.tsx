'use client';

import { useId, useState } from 'react';
import { cx } from '@/components/ui';

/**
 * Password input with a text Show/Hide toggle — not an eye icon. The toggle is
 * the design's substitute for a confirm-password field: you verify what you
 * typed by reading it. Paste is never blocked, and the autocomplete token is
 * set by the caller (current-password on login, new-password on signup).
 */
export function PasswordField({
  value,
  onChange,
  autoComplete,
  placeholder,
  invalid,
  label,
  labelRight,
}: {
  value: string;
  onChange: (v: string) => void;
  autoComplete: 'current-password' | 'new-password';
  placeholder: string;
  invalid?: boolean;
  label: string;
  labelRight?: React.ReactNode;
}) {
  const [show, setShow] = useState(false);
  const id = useId();

  return (
    <div>
      <div className="mb-1.5 flex items-center">
        <label htmlFor={id} className="text-[13px] font-semibold">
          {label}
        </label>
        {labelRight ? <span className="ml-auto">{labelRight}</span> : null}
      </div>
      <div className="relative">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
          className={cx(
            'w-full rounded-[10px] border bg-surface px-[13px] py-[11px] pr-16 text-[14.5px] outline-none transition',
            'focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
            invalid ? 'border-bad-line' : 'border-border-strong',
          )}
        />
        <button
          type="button"
          aria-pressed={show}
          onClick={() => setShow((v) => !v)}
          className={cx(
            'absolute right-1.5 top-1/2 -translate-y-1/2 rounded-[7px] px-2 py-1.5 text-[12.5px] font-semibold transition',
            show ? 'bg-accent-soft text-accent-dark' : 'text-muted hover:text-accent-dark',
          )}
        >
          {show ? 'Hide' : 'Show'}
        </button>
      </div>
    </div>
  );
}

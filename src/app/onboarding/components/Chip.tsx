'use client';

import { useState, type KeyboardEvent } from 'react';
import { cx } from '@/components/ui';

/**
 * The onboarding chip.
 *
 * Restyled from `MultiSelectPills` rather than replacing it: same toggle
 * semantics, the handoff's tokens, plus the ✦ provenance marker the app's
 * version has no concept of.
 *
 * ✦ means "we pulled this from your resume" and the handoff requires it stay
 * legible in both states — hence a different treatment on filled vs unfilled
 * chips rather than one colour that disappears against the accent fill.
 */
export function Chip({
  label,
  selected,
  fromResume,
  onToggle,
}: {
  label: string;
  selected: boolean;
  fromResume?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={selected}
      className={cx(
        'flex items-center gap-[7px] rounded-full px-[15px] py-[9px] text-[14px] font-medium transition-colors duration-150',
        selected
          ? 'bg-[var(--wv-accent-strong)] text-white'
          : 'bg-[var(--wv-surface)] text-[var(--wv-ink)] hover:border-[var(--wv-accent-strong)]',
      )}
      style={{
        border: `1px solid ${selected ? 'var(--wv-accent-strong)' : 'rgba(42,35,32,.18)'}`,
      }}
    >
      {fromResume ? (
        <span
          aria-hidden="true"
          className="text-[11px]"
          style={{
            // On a filled chip the glyph rides the white text at 85%; on an
            // unfilled one it takes the accent so it still reads.
            color: selected ? 'rgba(255,255,255,.85)' : 'var(--wv-accent-strong)',
          }}
        >
          ✦
        </span>
      ) : null}
      <span>{label}</span>
      <span className="sr-only">{fromResume ? ' (from your resume)' : ''}</span>
    </button>
  );
}

/**
 * The dashed "+ Add …" chip. Clicking swaps it for a text input that commits
 * on Enter and abandons on Escape or blur-while-empty.
 */
export function AddChip({
  label,
  placeholder,
  onAdd,
}: {
  label: string;
  placeholder: string;
  onAdd: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');

  function commit() {
    const value = draft.trim();
    setDraft('');
    setOpen(false);
    if (value) onAdd(value);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      setDraft('');
      setOpen(false);
    }
  }

  if (open) {
    return (
      <input
        autoFocus
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
        aria-label={placeholder}
        className="rounded-full bg-[var(--wv-surface)] px-[15px] py-[9px] text-[14px] font-medium text-[var(--wv-ink)] outline-none placeholder:text-[rgba(42,35,32,.4)]"
        style={{ border: '1px solid var(--wv-accent-strong)', minWidth: '11rem' }}
      />
    );
  }

  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="rounded-full bg-transparent px-[15px] py-[9px] text-[14px] font-medium text-[var(--wv-accent-strong)] transition-colors duration-150 hover:bg-[var(--wv-accent-soft)]"
      style={{ border: '1px dashed rgba(42,35,32,.26)' }}
    >
      {label}
    </button>
  );
}

/** Section label above each chip group. */
export function GroupLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cx('mb-[9px] text-[13.5px] font-bold text-[var(--wv-ink)]', className)}>
      {children}
    </div>
  );
}

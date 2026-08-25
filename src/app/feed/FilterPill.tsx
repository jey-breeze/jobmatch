'use client';

import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import type { FilterDef } from './filters';

/**
 * A filter as a pill that states its value and opens a counted menu.
 *
 * The pill IS the applied-filter display: idle it reads "Pay: Any", set it
 * reads "Pay: $150k+" and tints — never a row of dropdowns that look identical
 * whether or not they're doing anything. Each option shows its live result
 * count; zero options dim to 45% but stay clickable, because "0" is
 * information, not a reason to hide the option.
 */
export function FilterPill({
  def,
  value,
  counts,
  onPick,
}: {
  def: FilterDef;
  value: string;
  counts: Record<string, number>;
  onPick: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const isSet = value !== '';
  const current = def.options.find((o) => o.value === value) ?? def.options[0];

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  function openMenu() {
    setActive(Math.max(0, def.options.findIndex((o) => o.value === value)));
    setOpen(true);
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      openMenu();
      return;
    }
    if (!open) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(def.options.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      onPick(def.options[active].value);
      setOpen(false);
    }
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKey}
        className={cx(
          'flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-[12.5px] font-semibold transition',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
          isSet
            ? 'border-accent bg-accent-soft text-accent-dark'
            : 'border-border-strong bg-surface text-muted hover:border-accent',
        )}
      >
        {def.label}: {current.label}
        <span
          aria-hidden="true"
          className={cx('text-[9px] opacity-55 transition-transform', open && 'rotate-180')}
        >
          ▾
        </span>
      </button>

      {open ? (
        <ul
          role="listbox"
          className="absolute left-0 top-[calc(100%+6px)] z-30 min-w-[216px] rounded-[12px] border border-border-strong bg-surface p-1.5 shadow-[0_10px_26px_rgba(60,40,20,.12)]"
        >
          {def.options.map((opt, i) => {
            const count = counts[opt.value] ?? 0;
            const selected = opt.value === value;
            return (
              <li key={opt.value || 'any'} role="option" aria-selected={selected}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => {
                    onPick(opt.value);
                    setOpen(false);
                  }}
                  className={cx(
                    'flex w-full items-center gap-3 rounded-lg px-[11px] py-2 text-left text-[13px] transition',
                    i === active && 'bg-background',
                    selected ? 'font-semibold text-accent-dark' : 'text-foreground',
                    count === 0 && !selected && 'opacity-45',
                  )}
                >
                  <span className="min-w-0 flex-1">{opt.label}</span>
                  <span className="shrink-0 text-[11.5px] tabular-nums text-muted">{count}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

'use client';

import { useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { menuOptions, toggleOption, valueLabel, type FilterDef } from './filters';

/**
 * A filter as a pill that states its value and opens a counted menu.
 *
 * The pill IS the applied-filter display: idle it reads "Pay: Any", set it
 * reads "Pay: $150k+" and tints — never a row of dropdowns that look identical
 * whether or not they're doing anything. Each option shows its live result
 * count; zero options dim to 45% but stay clickable, because "0" is
 * information, not a reason to hide the option.
 *
 * A multi-select (Field) ticks options on and off and stays open while you
 * pick; its menu ends with Clear and the count the picks add up to.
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
  const options = menuOptions(def, counts);
  const picked = def.multi && value ? value.split(',') : [];
  const isOn = (v: string) => (def.multi ? picked.includes(v) : v === value);
  // A multi-select's picks never overlap (a job has one field), so they add up.
  const footerCount = isSet ? picked.reduce((n, v) => n + (counts[v] ?? 0), 0) : (counts[''] ?? 0);

  function choose(v: string) {
    if (def.multi) {
      onPick(toggleOption(value, v));
      return;
    }
    onPick(v);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  function openMenu() {
    setActive(Math.max(0, options.findIndex((o) => isOn(o.value))));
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
      setActive((a) => Math.min(options.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(options[active].value);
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
        {def.label}: {valueLabel(def, value)}
        <span
          aria-hidden="true"
          className={cx('text-[9px] opacity-55 transition-transform', open && 'rotate-180')}
        >
          ▾
        </span>
      </button>

      {open ? (
        <div className="absolute left-0 top-[calc(100%+6px)] z-30 min-w-[216px] rounded-[12px] border border-border-strong bg-surface p-1.5 shadow-[0_10px_26px_rgba(60,40,20,.12)]">
          <ul
            role="listbox"
            aria-multiselectable={def.multi ? true : undefined}
            className="m-0 max-h-[min(60vh,460px)] list-none overflow-y-auto p-0"
          >
            {options.map((opt, i) => {
              const count = counts[opt.value] ?? 0;
              const selected = isOn(opt.value);
              return (
                <li key={opt.value || 'any'} role="option" aria-selected={selected}>
                  <button
                    type="button"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => choose(opt.value)}
                    className={cx(
                      'flex w-full items-center gap-3 rounded-lg px-[11px] py-2 text-left text-[13px] transition',
                      i === active && 'bg-background',
                      selected ? 'font-semibold text-accent-dark' : 'text-foreground',
                      count === 0 && !selected && 'opacity-45',
                    )}
                  >
                    {def.multi ? (
                      <span
                        aria-hidden="true"
                        className={cx(
                          '-mr-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-[4px] border text-[10px] font-bold',
                          selected ? 'border-accent bg-accent text-accent-fg' : 'border-border-strong bg-surface',
                        )}
                      >
                        {selected ? '✓' : ''}
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1 whitespace-nowrap">{opt.label}</span>
                    <span className="shrink-0 text-[11.5px] tabular-nums text-muted">{count}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {def.multi ? (
            <div className="mt-1 flex items-center justify-between gap-4 border-t border-border px-[11px] pt-2 pb-1">
              <button
                type="button"
                disabled={!isSet}
                onClick={() => onPick('')}
                className="text-[12px] font-medium text-muted underline enabled:hover:text-foreground disabled:no-underline disabled:opacity-45"
              >
                Clear
              </button>
              <span className="text-[12px] tabular-nums text-muted">
                {footerCount} {footerCount === 1 ? 'role' : 'roles'}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

'use client';

import { useId, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { matchOptions, nextHighlight, type ComboOption } from './combobox';

/**
 * Pick one field from a closed vocabulary.
 *
 * There is deliberately no "press Enter to add" escape. The area vocabulary is
 * shared by the résumé parser and the job reader, and both sides must name a
 * field with the same word or a match can never happen. A field somebody typed
 * themselves would match no posting ever written, and would quietly score as
 * zero years against whatever the job actually asked for. Offering it would be
 * offering a dead end.
 *
 * Follows the ARIA combobox pattern: the input owns the listbox, the highlight
 * travels by `aria-activedescendant` rather than by moving focus, and Escape
 * closes without committing.
 */
export function FieldCombobox({
  options,
  used,
  onSelect,
  placeholder = 'Add a field — type to search',
}: {
  options: readonly ComboOption[];
  used: readonly string[];
  onSelect: (value: string) => void;
  placeholder?: string;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const optionId = (i: number) => `${listId}-${i}`;

  const results = matchOptions(options, query, used);
  const showList = open && (results.length > 0 || query.trim() !== '');

  function choose(index: number) {
    const option = results[index];
    if (!option) return;
    onSelect(option.value);
    setQuery('');
    setHighlight(-1);
    setOpen(false);
  }

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={highlight >= 0 ? optionId(highlight) : undefined}
        aria-label="Add a field"
        value={query}
        placeholder={placeholder}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          // Deferred so a click on an option lands before the list unmounts.
          window.setTimeout(() => setOpen(false), 120);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setHighlight(-1);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            setOpen(true);
            setHighlight((h) => nextHighlight(h, results.length, e.key === 'ArrowDown' ? 1 : -1));
            return;
          }
          if (e.key === 'Enter') {
            e.preventDefault();
            // Enter with nothing highlighted takes the best match, which is
            // what typing three letters and hitting Enter should mean.
            choose(highlight >= 0 ? highlight : 0);
            return;
          }
          if (e.key === 'Escape') {
            setOpen(false);
            setHighlight(-1);
          }
        }}
        className={cx(
          'w-full rounded-[10px] border border-dashed border-border bg-transparent px-3 py-2 text-sm',
          'outline-none transition placeholder:text-muted',
          'focus:border-solid focus:border-accent focus:bg-surface',
        )}
      />

      {showList ? (
        <ul
          id={listId}
          role="listbox"
          className={cx(
            'absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-auto rounded-[10px]',
            'border border-border bg-surface py-1 shadow-[0_10px_26px_rgba(60,40,20,.14)]',
          )}
        >
          {results.length === 0 ? (
            <li className="px-3 py-2 text-[12.5px] text-muted">
              No field called “{query.trim()}”. Pick from the list.
            </li>
          ) : (
            results.map((option, index) => (
              <li
                key={option.value}
                id={optionId(index)}
                role="option"
                aria-selected={index === highlight}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(index)}
                onMouseEnter={() => setHighlight(index)}
                className={cx(
                  'cursor-pointer px-3 py-1.5 text-sm',
                  index === highlight ? 'bg-accent-soft text-accent-dark' : 'text-foreground',
                )}
              >
                {option.label}
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}

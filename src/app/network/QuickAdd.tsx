'use client';

import { useState, useTransition } from 'react';
import { cx } from '@/components/ui';
import { createContact } from './actions';

/** A LinkedIn profile URL — anything on linkedin.com. */
const LINKEDIN_RE = /(?:https?:\/\/)?(?:[\w-]+\.)?linkedin\.com\/\S+/i;

/**
 * Parses one quick-add line into contact fields.
 *
 * Two shapes. A LinkedIn URL stores the URL and leaves the name blank — a URL
 * cannot tell us a real name (the slug is a guess with trailing hash chars),
 * and a wrong name is worse than an empty one the user fills in from the row.
 * Otherwise it's "Name, Company" split on the first comma; the rest — role,
 * email, everything — is added later from the row. This is the escape from the
 * nine-field form, so it stays one line.
 */
export function parseQuickAdd(raw: string): { name: string; company: string | null; linkedin: string | null } | null {
  const text = raw.trim();
  if (!text) return null;

  const linked = text.match(LINKEDIN_RE);
  if (linked) {
    const url = linked[0].startsWith('http') ? linked[0] : `https://${linked[0]}`;
    return { name: '', company: null, linkedin: url };
  }

  const comma = text.indexOf(',');
  if (comma === -1) return { name: text, company: null, linkedin: null };
  return {
    name: text.slice(0, comma).trim(),
    company: text.slice(comma + 1).trim() || null,
    linkedin: null,
  };
}

export function QuickAdd({ onAdded }: { onAdded?: (name: string) => void }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function submit() {
    const parsed = parseQuickAdd(value);
    if (!parsed) return;
    // A bare LinkedIn URL has no name yet; the row opens for editing, so the
    // contact is created with a placeholder the user replaces. A typed line
    // without a name never happens (parse returns the text as the name).
    const name = parsed.name || 'New contact';

    setError(null);
    startTransition(async () => {
      const res = await createContact({ name, company: parsed.company ?? undefined, linkedin: parsed.linkedin ?? undefined });
      if (res.error) {
        setError(res.error);
        return;
      }
      setValue('');
      onAdded?.(name);
    });
  }

  return (
    <div>
      <div className="flex items-center gap-2 rounded-[13px] border border-border bg-surface p-2.5 shadow-[0_1px_2px_rgba(60,40,20,.05)]">
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={'Add someone — "Maya Rodriguez, Ramp" or paste a LinkedIn URL'}
          className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted"
        />
        <button
          type="button"
          onClick={submit}
          disabled={isPending || value.trim() === ''}
          className={cx(
            'shrink-0 rounded-[9px] bg-accent-dark px-4 py-2 text-[13px] font-semibold text-accent-fg transition',
            'hover:brightness-105 disabled:opacity-50',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground',
          )}
        >
          {isPending ? 'Adding…' : 'Add'}
        </button>
      </div>
      <p className="m-0 mt-1.5 px-1 text-[11.5px] text-muted">
        Name and company is enough — role, email and the rest can come later, from the row.
      </p>
      {error ? <p className="m-0 mt-1 px-1 text-[11.5px] text-danger">{error}</p> : null}
    </div>
  );
}

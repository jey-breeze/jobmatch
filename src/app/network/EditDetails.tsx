'use client';

import { useState, useTransition } from 'react';
import { cx } from '@/components/ui';
import type { Contact } from '@/lib/types';
import { updateContact } from './actions';

/**
 * The fields quick-add deliberately skips, edited later from the row — role,
 * company, email, LinkedIn, goal. This is the other half of "quick add is one
 * line": capture is fast, detail is here when you want it.
 *
 * No status field: it was retired from the UI. The column still exists, this
 * form just never writes it.
 */
export function EditDetails({ contact, onDone }: { contact: Contact; onDone: () => void }) {
  const [form, setForm] = useState({
    name: contact.name,
    role: contact.role ?? '',
    company: contact.company ?? '',
    email: contact.email ?? '',
    linkedin: contact.linkedin ?? '',
    goal: contact.goal ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function save() {
    setError(null);
    startTransition(async () => {
      const res = await updateContact(contact.id, {
        name: form.name.trim(),
        role: form.role.trim() || undefined,
        company: form.company.trim() || undefined,
        email: form.email.trim() || undefined,
        linkedin: form.linkedin.trim() || undefined,
        goal: form.goal.trim() || undefined,
      });
      if (res.error) setError(res.error);
      else onDone();
    });
  }

  const field = 'w-full rounded-[9px] border border-border bg-surface px-2.5 py-1.5 text-sm outline-none transition focus:border-accent';

  return (
    <div className="mb-2.5 rounded-[11px] border border-border bg-background p-[11px]">
      <div className="grid gap-2 sm:grid-cols-2">
        {([
          ['name', 'Name'],
          ['role', 'Role'],
          ['company', 'Company'],
          ['email', 'Email'],
          ['linkedin', 'LinkedIn'],
          ['goal', 'Goal'],
        ] as const).map(([key, label]) => (
          <label key={key} className={key === 'goal' ? 'sm:col-span-2' : ''}>
            <span className="mb-1 block text-[11.5px] font-semibold text-muted">{label}</span>
            <input
              type={key === 'email' ? 'email' : 'text'}
              value={form[key]}
              onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
              className={field}
            />
          </label>
        ))}
      </div>
      {error ? <p className="m-0 mt-2 text-[11.5px] text-danger">{error}</p> : null}
      <div className="mt-2.5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onDone}
          className="rounded-[9px] border border-border-strong bg-surface px-3 py-1.5 text-[12.5px] font-semibold transition hover:bg-background"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={save}
          disabled={isPending || form.name.trim() === ''}
          className={cx(
            'rounded-[9px] bg-accent-dark px-3 py-1.5 text-[12.5px] font-semibold text-accent-fg transition',
            'hover:brightness-105 disabled:opacity-60',
          )}
        >
          {isPending ? 'Saving…' : 'Save'}
        </button>
      </div>
    </div>
  );
}

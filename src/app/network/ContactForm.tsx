'use client';

import { useState, useTransition } from 'react';
import { Alert, Button } from '@/components/ui';
import type { Contact } from '@/lib/types';
import { createContact, updateContact } from './actions';
import { GOAL_OPTIONS, STATUS_OPTIONS, type ContactFormValues } from './contacts';

const FIELDS: { key: keyof ContactFormValues; label: string; type?: string; placeholder?: string }[] = [
  { key: 'name', label: 'Name', placeholder: 'Maya Rodriguez' },
  { key: 'company', label: 'Company', placeholder: 'Ramp' },
  { key: 'role', label: 'Role', placeholder: 'VP of Engineering' },
  { key: 'email', label: 'Email', type: 'email', placeholder: 'maya@ramp.com' },
  { key: 'linkedin', label: 'LinkedIn', placeholder: 'linkedin.com/in/maya' },
];

const inputClass =
  'w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent';

/** Create form when `contact` is absent, edit form when present. */
export function ContactForm({ contact, onDone }: { contact?: Contact; onDone: () => void }) {
  const [values, setValues] = useState<ContactFormValues>({
    name: contact?.name ?? '',
    company: contact?.company ?? '',
    role: contact?.role ?? '',
    email: contact?.email ?? '',
    linkedin: contact?.linkedin ?? '',
    status: contact?.status ?? '',
    goal: contact?.goal ?? '',
    follow_up_date: contact?.follow_up_date ?? '',
    notes: contact?.notes ?? '',
  });
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function set(key: keyof ContactFormValues, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  function submit() {
    setError(null);
    startTransition(async () => {
      const res = contact ? await updateContact(contact.id, values) : await createContact(values);
      if (res.error) setError(res.error);
      else onDone();
    });
  }

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.key} className="block">
            <span className="mb-1 block text-xs font-medium text-muted">{f.label}</span>
            <input
              type={f.type ?? 'text'}
              value={values[f.key] ?? ''}
              placeholder={f.placeholder}
              onChange={(e) => set(f.key, e.target.value)}
              className={inputClass}
            />
          </label>
        ))}

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Follow-up date</span>
          <input
            type="date"
            value={values.follow_up_date ?? ''}
            onChange={(e) => set('follow_up_date', e.target.value)}
            className={inputClass}
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Status</span>
          <input
            list="contact-status-options"
            value={values.status ?? ''}
            placeholder="Pick or type…"
            onChange={(e) => set('status', e.target.value)}
            className={inputClass}
          />
          <datalist id="contact-status-options">
            {STATUS_OPTIONS.map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
        </label>

        <label className="block">
          <span className="mb-1 block text-xs font-medium text-muted">Goal</span>
          <input
            list="contact-goal-options"
            value={values.goal ?? ''}
            placeholder="Pick or type…"
            onChange={(e) => set('goal', e.target.value)}
            className={inputClass}
          />
          <datalist id="contact-goal-options">
            {GOAL_OPTIONS.map((o) => (
              <option key={o} value={o} />
            ))}
          </datalist>
        </label>
      </div>

      <label className="block">
        <span className="mb-1 block text-xs font-medium text-muted">Notes</span>
        <textarea
          value={values.notes ?? ''}
          rows={2}
          placeholder="How you met, what you talked about…"
          onChange={(e) => set('notes', e.target.value)}
          className={inputClass}
        />
      </label>

      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="flex gap-2">
        <Button size="sm" disabled={isPending} onClick={submit}>
          {isPending ? 'Saving…' : contact ? 'Save changes' : 'Add contact'}
        </Button>
        <Button size="sm" variant="secondary" disabled={isPending} onClick={onDone}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

'use client';

import { useState, useTransition } from 'react';
import { Button, Card } from '@/components/ui';
import type { Contact, ContactInteraction } from '@/lib/types';
import { deleteContact } from './actions';
import { ContactForm } from './ContactForm';
import { formatFollowUp } from './contacts';
import { InteractionLog } from './InteractionLog';

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? '')
    .join('');
}

function linkHref(value: string): string {
  return /^https?:\/\//.test(value) ? value : `https://${value}`;
}

export function ContactCard({
  contact,
  interactions,
  today,
}: {
  contact: Contact;
  interactions: ContactInteraction[];
  today: string;
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (editing) {
    return (
      <Card>
        <ContactForm contact={contact} onDone={() => setEditing(false)} />
      </Card>
    );
  }

  function del() {
    setError(null);
    startTransition(async () => {
      const res = await deleteContact(contact.id);
      if (res.error) {
        setError(res.error);
        setConfirming(false);
      }
    });
  }

  const subtitle = [contact.role, contact.company].filter(Boolean).join(' · ');
  const followUpOverdue = contact.follow_up_date !== null && contact.follow_up_date <= today;

  return (
    <Card className="flex flex-col gap-2 transition hover:-translate-y-px hover:border-[#e39a6e]">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/15 text-sm font-bold text-accent">
          {initialsOf(contact.name)}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{contact.name}</p>
          <p className="truncate text-xs text-muted">{subtitle || '—'}</p>
        </div>
      </div>

      {contact.status || contact.goal || contact.follow_up_date ? (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {contact.status ? (
            <span className="rounded-full bg-border/60 px-2 py-0.5 font-medium text-muted">
              {contact.status}
            </span>
          ) : null}
          {contact.goal ? (
            <span className="rounded-full bg-accent/15 px-2 py-0.5 font-medium text-accent">
              {contact.goal}
            </span>
          ) : null}
          {contact.follow_up_date ? (
            <span
              className={
                followUpOverdue
                  ? 'rounded-full bg-danger/10 px-2 py-0.5 font-semibold text-danger'
                  : 'rounded-full bg-border/40 px-2 py-0.5 text-muted'
              }
            >
              Follow up {formatFollowUp(contact.follow_up_date, today)}
            </span>
          ) : null}
        </div>
      ) : null}

      {contact.email || contact.linkedin ? (
        <div className="flex flex-col gap-0.5 text-xs">
          {contact.email ? (
            <a href={`mailto:${contact.email}`} className="truncate text-accent hover:underline">
              {contact.email}
            </a>
          ) : null}
          {contact.linkedin ? (
            <a
              href={linkHref(contact.linkedin)}
              target="_blank"
              rel="noopener noreferrer"
              className="truncate text-accent hover:underline"
            >
              {contact.linkedin}
            </a>
          ) : null}
        </div>
      ) : null}

      {contact.notes ? (
        <p className="whitespace-pre-wrap text-xs text-muted">{contact.notes}</p>
      ) : null}

      <div className="border-t border-border pt-2">
        <InteractionLog contactId={contact.id} interactions={interactions} today={today} />
      </div>

      {error ? <p className="text-xs text-danger">{error}</p> : null}

      <div className="mt-1 flex gap-2 border-t border-border pt-2">
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
          Edit
        </Button>
        {confirming ? (
          <>
            <Button size="sm" variant="danger" disabled={isPending} onClick={del}>
              {isPending ? 'Deleting…' : 'Confirm delete'}
            </Button>
            <Button size="sm" variant="secondary" disabled={isPending} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </>
        ) : (
          <Button size="sm" variant="danger" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        )}
      </div>
    </Card>
  );
}

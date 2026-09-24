'use client';

import { useState, useTransition } from 'react';
import { ZoneBubble } from '@/components/ZoneBubble';
import type { Contact, ContactInteraction } from '@/lib/types';
import { addInteraction, deleteContact, setFollowUp, updateContact } from './actions';
import { withNewContacts } from './contacts';
import { ContactRow } from './ContactRow';
import { Toast } from './Toast';
import { groupContacts, nextFollowUpDate, followUpChip, type NextFollowUpKey } from './follow-up';
import type { TouchKind } from './LogTouchForm';
import type { ContactEdits } from './EditDetails';

export interface ContactWithLog {
  contact: Contact;
  interactions: ContactInteraction[];
}

/**
 * Owns the contact list so a save can move a row between groups the instant it
 * succeeds, instead of waiting for a server round-trip and full re-render. The
 * server actions still run and still revalidate Home; this local model is what
 * makes the move feel like cause and effect.
 *
 * `movedId` marks the row that most recently changed groups, so it can play
 * the entrance transition once. Cleared after the animation window.
 */
export function NetworkView({
  initial,
  today,
}: {
  initial: ContactWithLog[];
  today: string;
}) {
  const [list, setList] = useState(initial);
  const [seenInitial, setSeenInitial] = useState(initial);
  const [movedId, setMovedId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; nonce: number } | null>(null);
  const [, startTransition] = useTransition();

  // Quick-add lives as a sibling and creates contacts through a server action
  // that revalidates this route. That refreshes the `initial` prop but not this
  // component's local list (useState snapshots only its first value), so a
  // newly added contact would otherwise not appear until a full reload. When
  // the prop changes, merge in any contact the server now knows about that the
  // local list does not, newest-first, without disturbing the optimistic state
  // of rows already here. Done during render, React's pattern for adjusting
  // state when a prop changes, rather than in an effect that renders twice.
  if (initial !== seenInitial) {
    setSeenInitial(initial);
    setList(withNewContacts(list, initial));
  }

  function showToast(message: string) {
    const nonce = (toast?.nonce ?? 0) + 1;
    setToast({ message, nonce });
    // Auto-dismiss. Keyed on nonce so a newer toast cancels this clear.
    setTimeout(() => setToast((cur) => (cur?.nonce === nonce ? null : cur)), 2300);
  }

  /** Marks a row as just-moved for one animation window. */
  function flagMoved(id: string) {
    setMovedId(id);
    setTimeout(() => setMovedId((cur) => (cur === id ? null : cur)), 320);
  }

  function replace(id: string, fn: (entry: ContactWithLog) => ContactWithLog) {
    setList((cur) => cur.map((e) => (e.contact.id === id ? fn(e) : e)));
  }

  async function handleLog(id: string, input: { kind: TouchKind; note: string; next: NextFollowUpKey }) {
    const nextDate = nextFollowUpDate(input.next, today);
    const before = list.find((e) => e.contact.id === id);
    const wasDue = before ? followUpChip(before.contact.follow_up_date, today).state : 'none';

    return await new Promise<string | null>((resolve) => {
      startTransition(async () => {
        const res = await addInteraction(id, { kind: input.kind, note: input.note }, nextDate);
        if (res.error) {
          resolve(res.error);
          return;
        }
        // Prepend the new touch (newest-first) and reschedule locally.
        const entry: ContactInteraction = {
          id: `optimistic-${Date.now()}`,
          contact_id: id,
          kind: input.kind,
          occurred_on: today,
          note: input.note || null,
        };
        replace(id, (e) => ({
          contact: { ...e.contact, follow_up_date: nextDate },
          interactions: [entry, ...e.interactions],
        }));

        // If the row leaves the Follow-up group, animate and confirm it.
        const nowState = followUpChip(nextDate, today).state;
        const leftDueGroup = (wasDue === 'overdue' || wasDue === 'due') && nowState === 'upcoming';
        if (leftDueGroup) flagMoved(id);
        showToast(
          nextDate
            ? `Logged — next follow-up ${followUpChip(nextDate, today).label}`
            : 'Logged — no follow-up set',
        );
        resolve(null);
      });
    });
  }

  async function handleSetFollowUp(id: string, date: string | null) {
    return await new Promise<string | null>((resolve) => {
      startTransition(async () => {
        const res = await setFollowUp(id, date);
        if (res.error) {
          resolve(res.error);
          return;
        }
        replace(id, (e) => ({ ...e, contact: { ...e.contact, follow_up_date: date } }));
        flagMoved(id);
        resolve(null);
      });
    });
  }

  async function handleEdit(id: string, edits: ContactEdits) {
    return await new Promise<string | null>((resolve) => {
      startTransition(async () => {
        const res = await updateContact(id, edits);
        if (res.error) {
          resolve(res.error);
          return;
        }
        replace(id, (e) => ({
          ...e,
          contact: {
            ...e.contact,
            name: edits.name ?? e.contact.name,
            role: edits.role ?? null,
            company: edits.company ?? null,
            email: edits.email ?? null,
            linkedin: edits.linkedin ?? null,
            goal: edits.goal ?? null,
          },
        }));
        resolve(null);
      });
    });
  }

  async function handleDelete(id: string) {
    return await new Promise<string | null>((resolve) => {
      startTransition(async () => {
        const res = await deleteContact(id);
        if (res.error) {
          resolve(res.error);
          return;
        }
        setList((cur) => cur.filter((e) => e.contact.id !== id));
        resolve(null);
      });
    });
  }

  const contacts = list.map((e) => e.contact);
  const { due, everyone } = groupContacts(contacts, today);
  const logsById = new Map(list.map((e) => [e.contact.id, e.interactions]));

  const renderRow = (contact: Contact) => (
    <ContactRow
      key={contact.id}
      contact={contact}
      interactions={logsById.get(contact.id) ?? []}
      today={today}
      justMoved={movedId === contact.id}
      onLog={(input) => handleLog(contact.id, input)}
      onSetFollowUp={(date) => handleSetFollowUp(contact.id, date)}
      onEdit={(edits) => handleEdit(contact.id, edits)}
      onDelete={() => handleDelete(contact.id)}
    />
  );

  return (
    <div className="flex flex-col gap-3.5">
      <ZoneBubble
        label="Follow up"
        tone="danger"
        count={
          <span className="rounded-full bg-bad-bg px-2 py-0.5 text-[11px] font-bold text-bad-ink tabular-nums">
            {due.length}
          </span>
        }
      >
        {due.length === 0 ? (
          <p className="m-0 px-1 py-1 text-[12.5px] text-muted">Nothing due. Nice.</p>
        ) : (
          due.map(renderRow)
        )}
      </ZoneBubble>

      <ZoneBubble
        label="Everyone"
        count={<span className="text-[12.5px] font-semibold text-muted tabular-nums">{everyone.length}</span>}
      >
        {everyone.length === 0 ? (
          <p className="m-0 px-1 py-1 text-[12.5px] text-muted">Everyone due is up top.</p>
        ) : (
          everyone.map(renderRow)
        )}
      </ZoneBubble>

      {/* key remounts on each toast so the entrance replays for identical text */}
      <Toast key={toast?.nonce ?? 0} message={toast?.message ?? null} />
    </div>
  );
}

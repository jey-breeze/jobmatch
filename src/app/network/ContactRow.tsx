'use client';

import { useRef, useState, useTransition } from 'react';
import { cx } from '@/components/ui';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import type { Contact, ContactInteraction } from '@/lib/types';
import { ContactAvatar } from './ContactAvatar';
import { FollowUpChip } from './FollowUpChip';
import { LogTouchForm, type TouchKind } from './LogTouchForm';
import { EditDetails, type ContactEdits } from './EditDetails';
import { followUpChip, lastTouchLabel, type NextFollowUpKey } from './follow-up';
import { formatInteractionDate } from './interactions';

/**
 * One person, as a row that expands in place. Presentational and controlled:
 * it owns its open/log/edit/menu UI state, but every data change is handed up
 * to NetworkView, which owns the list and can move the row between groups.
 *
 * `justMoved` plays a one-shot entrance when the row lands in a new group after
 * a save. The chip is keyed by its state so React swaps it, and a CSS
 * transition crossfades the change. Both are skipped under reduced motion.
 */
export function ContactRow({
  contact,
  interactions,
  today,
  justMoved,
  onLog,
  onSetFollowUp,
  onEdit,
  onDelete,
}: {
  contact: Contact;
  interactions: ContactInteraction[];
  today: string;
  justMoved: boolean;
  onLog: (input: { kind: TouchKind; note: string; next: NextFollowUpKey }) => Promise<string | null>;
  onSetFollowUp: (date: string | null) => Promise<string | null>;
  onEdit: (edits: ContactEdits) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
}) {
  const [open, setOpen] = useState(false);
  const [logging, setLogging] = useState(false);
  const [editing, setEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const dateInput = useRef<HTMLInputElement>(null);

  const chip = followUpChip(contact.follow_up_date, today);
  const overdue = chip.state === 'overdue';

  /** Runs an async row action, surfacing its error and closing on success. */
  function run(fn: () => Promise<string | null>, onOk?: () => void) {
    setError(null);
    startTransition(async () => {
      const err = await fn();
      if (err) setError(err);
      else onOk?.();
    });
  }

  return (
    <div
      className={cx(
        'overflow-hidden rounded-[11px] border bg-surface transition',
        overdue
          ? 'border-bad-line shadow-[0_2px_8px_-4px_rgba(180,71,47,.35)]'
          : 'border-border shadow-[0_1px_2px_rgba(60,40,20,.05)]',
        open ? '' : 'hover:border-border-strong hover:shadow-[0_4px_12px_-6px_rgba(60,40,20,.3)]',
        // Entrance when the row lands in a new group after a save.
        justMoved && 'motion-safe:animate-[wv-row-in_260ms_ease-out]',
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-3 px-[13px] py-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
      >
        <ContactAvatar name={contact.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold">{contact.name}</span>
          <span className="block truncate text-[12.5px] text-muted">
            {[contact.role, contact.company].filter(Boolean).join(' · ') || 'No role or company yet'}
            <span className="sm:hidden">
              {' · '}
              {lastTouchLabel(interactions, today)}
            </span>
          </span>
        </span>
        <span className="hidden shrink-0 text-[11.5px] tabular-nums text-muted sm:block">
          {lastTouchLabel(interactions, today)}
        </span>
        {chip.state === 'none' ? null : (
          // Keyed by state so the crossfade plays when it changes on a save.
          <span
            key={chip.state}
            className="motion-safe:animate-[wv-fade-in_220ms_ease-out]"
          >
            <FollowUpChip state={chip.state} label={chip.label} />
          </span>
        )}
      </button>

      {chip.state === 'none' && !open ? (
        <div className="-mt-1 flex justify-end px-[13px] pb-2.5">
          <FollowUpChip state="none" label="" onSetFollowUp={() => dateInput.current?.showPicker()} />
        </div>
      ) : null}

      <input
        ref={dateInput}
        type="date"
        className="sr-only"
        min={today}
        onChange={(e) => e.target.value && run(() => onSetFollowUp(e.target.value))}
      />

      {open ? (
        <div className="px-[15px] pb-[15px] pl-[15px] sm:pl-[61px]">
          {contact.goal ? (
            <p className="m-0 mb-2.5 rounded-[9px] bg-background px-3 py-2 text-[12.5px] text-muted">
              <span className="font-semibold text-foreground">Goal:</span> {contact.goal}
            </p>
          ) : null}

          {interactions.length === 0 ? (
            <p className="m-0 mb-2.5 text-[12.5px] text-muted">No touches logged yet.</p>
          ) : (
            <ul className="m-0 mb-2.5 list-none p-0">
              {interactions.map((it) => (
                <li
                  key={it.id}
                  className="flex items-baseline gap-2.5 border-t border-border py-1.5 text-[12.5px] first:border-t-0"
                >
                  {it.kind ? (
                    <span className="shrink-0 rounded-md border border-border bg-background px-2 py-0.5 text-[10.5px] font-bold text-muted">
                      {it.kind}
                    </span>
                  ) : null}
                  <span className="min-w-0 flex-1 text-muted">{it.note ?? '—'}</span>
                  <span className="shrink-0 text-[11.5px] tabular-nums text-muted">
                    {formatInteractionDate(it.occurred_on)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {editing ? (
            <EditDetails
              contact={contact}
              saving={isPending}
              onCancel={() => setEditing(false)}
              onSave={(edits) => run(() => onEdit(edits), () => setEditing(false))}
            />
          ) : null}

          {logging ? (
            <div className="mb-2.5">
              <LogTouchForm
                saving={isPending}
                onSave={(input) => run(() => onLog(input), () => setLogging(false))}
              />
            </div>
          ) : null}

          {error ? <p className="m-0 mb-2 text-[11.5px] text-danger">{error}</p> : null}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLogging((v) => !v)}
              className="rounded-[9px] border border-border-strong bg-surface px-3 py-1.5 text-[12.5px] font-semibold transition hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
            >
              {logging ? 'Close' : 'Log a touch'}
            </button>
            {contact.email ? (
              <a
                href={`mailto:${contact.email}`}
                className="rounded px-1.5 py-1 text-[12.5px] font-medium text-muted hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              >
                Email
              </a>
            ) : null}
            {contact.linkedin ? (
              <a
                href={contact.linkedin}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded px-1.5 py-1 text-[12.5px] font-medium text-muted hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              >
                LinkedIn
              </a>
            ) : null}

            <div className="relative ml-auto">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((v) => !v)}
                onBlur={() => setTimeout(() => setMenuOpen(false), 120)}
                className="rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold text-muted transition hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
              >
                More
              </button>
              {menuOpen ? (
                <div
                  role="menu"
                  className="absolute right-0 top-[calc(100%+4px)] z-10 min-w-[160px] overflow-hidden rounded-[10px] border border-border-strong bg-surface shadow-[0_10px_26px_rgba(60,40,20,.14)]"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setEditing(true);
                      setMenuOpen(false);
                    }}
                    className="block w-full px-3.5 py-2 text-left text-[13px] text-muted hover:bg-background"
                  >
                    Edit details
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setMenuOpen(false);
                      dateInput.current?.showPicker();
                    }}
                    className="block w-full px-3.5 py-2 text-left text-[13px] text-muted hover:bg-background"
                  >
                    Change follow-up
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmDelete(true);
                    }}
                    className="block w-full px-3.5 py-2 text-left text-[13px] text-danger hover:bg-background"
                  >
                    Delete…
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete ${contact.name}?`}
        body="Their interaction log goes too. This can't be undone."
        confirmLabel="Delete"
        pending={isPending}
        onConfirm={() => run(onDelete, () => setConfirmDelete(false))}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTrack } from '@/lib/analytics/useTrack';
import { cx, scoreBand } from '@/components/ui';
import { formatSalary, formatAgeShort, isNewToday } from './format';
import { denyRoles } from './actions';
import {
  dismissedMessage,
  roleJobIds,
  toDismissedRole,
  UNDO_WINDOW_MS,
  withoutDismissed,
} from './dismiss';
import type { FeedGroup } from './group';
import type { CandidateProfile } from './decision-card';
import { DecisionCard } from './DecisionCard';

/**
 * Feed master-detail. The list starts centered; selecting a row slides it left
 * and opens the full job in the decision card (see DecisionCard, with all its
 * decision/apply logic). Selection is client state so the reflow animates
 * instantly off already-loaded data — no navigation, no fetch. On mobile the
 * detail replaces the list (a "Back to list" control returns).
 */
/**
 * How long a row must be hovered before we start reformatting its description.
 *
 * Reformatting takes 4-9 seconds, so starting it when the user shows intent —
 * rather than when they click — is the difference between a wait and no wait.
 * The dwell time keeps a scroll past a row from spending anything: a cursor
 * crossing the list touches many rows for a few milliseconds each.
 */

/**
 * Cap per mounted feed. The daily budget is enforced server-side regardless;
 * this stops one long browsing session from quietly eating it before the user
 * has opened anything.
 */

export function FeedSplit({
  groups,
  candidate,
  initialJobId,
  today,
}: {
  groups: FeedGroup[];
  /** Local YYYY-MM-DD, for the row's "New today" flag. */
  today: string;
  /**
   * Job to open on arrival, from `/feed?job=<id>`. Home's queue preview links
   * straight to a role, and without this the link landed on the list with
   * nothing selected — the reader would have to find the row again.
   */
  initialJobId?: string | null;
  /** Résumé signal the requirements checklist compares against. */
  candidate: CandidateProfile;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(initialJobId ?? null);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  // Roles waiting out the undo window. The ref is what the timer reads; the
  // state is what the toast renders.
  const [waiting, setWaiting] = useState<FeedGroup[]>([]);
  const waitingRef = useRef<FeedGroup[]>([]);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [dismissError, setDismissError] = useState<string | null>(null);

  const visible = withoutDismissed(groups, hidden);
  const selected = selectedId ? (visible.find((g) => g.job_id === selectedId) ?? null) : null;
  const open = selected !== null;

  const setWaitingRoles = useCallback((next: FeedGroup[]) => {
    waitingRef.current = next;
    setWaiting(next);
  }, []);

  const unhide = useCallback((batch: FeedGroup[]) => {
    const ids = roleJobIds(batch.map(toDismissedRole));
    setHidden((current) => new Set([...current].filter((id) => !ids.includes(id))));
  }, []);

  const sendWaiting = useCallback(() => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = null;

    const batch = waitingRef.current;
    if (batch.length === 0) return;
    setWaitingRoles([]);

    const fail = (message: string) => {
      unhide(batch);
      setDismissError(message);
    };
    denyRoles(batch.map(toDismissedRole))
      .then((res) => {
        if (res.error) fail(res.error);
      })
      .catch((err: unknown) => {
        fail(err instanceof Error ? err.message : 'Failed to deny that job.');
      });
  }, [setWaitingRoles, unhide]);

  // Leaving the feed ends the window early, so a dismissal isn't lost.
  useEffect(() => sendWaiting, [sendWaiting]);

  const undoDismiss = useCallback(() => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = null;
    unhide(waitingRef.current);
    setWaitingRoles([]);
  }, [setWaitingRoles, unhide]);

  const track = useTrack();
  // What was open, when it opened, and whether it was decided. Closing a card
  // without deciding is the signal nothing else in the app records: every
  // other trace we keep comes from somebody who already acted.
  const opened = useRef<{ jobId: string; score: number; at: number; decided: boolean } | null>(
    null,
  );

  const closeCurrent = useCallback(() => {
    const previous = opened.current;
    opened.current = null;
    if (!previous || previous.decided) return;
    track('card_closed_without_decision', {
      job_id: previous.jobId,
      score: previous.score,
      dwell_ms: Date.now() - previous.at,
    });
  }, [track]);

  const openCard = useCallback(
    (group: FeedGroup, position: number) => {
      if (opened.current?.jobId === group.job_id) return;
      closeCurrent();
      opened.current = {
        jobId: group.job_id,
        score: group.score ?? 0,
        at: Date.now(),
        decided: false,
      };
      setSelectedId(group.job_id);
      track('card_opened', { job_id: group.job_id, score: group.score ?? 0, position });
    },
    [closeCurrent, track],
  );

  function dismiss(group: FeedGroup) {
    setDismissError(null);
    if (opened.current?.jobId === group.job_id) {
      // A dismissal is a decision, not a card closed in silence.
      opened.current.decided = true;
      closeCurrent();
      setSelectedId(null);
    }
    setHidden((current) => new Set([...current, ...roleJobIds([toDismissedRole(group)])]));
    setWaitingRoles([...waitingRef.current, group]);

    // Each click restarts the window, so a run of dismissals is one write and
    // Undo brings back the whole run.
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(sendWaiting, UNDO_WINDOW_MS);
  }

  return (
    <div className="feed-split" data-open={open}>
      <div
        className={cx('feed-list-col flex flex-col gap-2.5', open ? 'hidden md:flex' : 'flex')}
      >
        {dismissError ? (
          <p role="alert" className="m-0 text-[13px] text-danger">
            {dismissError}
          </p>
        ) : null}
        {visible.map((group, index) => (
          <FeedRow
            key={group.job_id}
            group={group}
            today={today}
            compact={open}
            selected={group.job_id === selectedId}
            onSelect={() => openCard(group, index)}
            onDismiss={group.status === 'pending' ? () => dismiss(group) : undefined}
          />
        ))}
      </div>

      <div className={cx('feed-detail-pane min-w-0 overflow-hidden', open ? 'block' : 'hidden md:block')}>
        {selected ? (
          <div>
            <button
              type="button"
              onClick={() => {
                closeCurrent();
                setSelectedId(null);
              }}
              className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              <span aria-hidden="true">←</span> Back to list
            </button>
            <DecisionCard
              key={selected.job_id}
              job={selected}
              candidate={candidate}
              onDecided={() => {
                // Marks the open card decided so closing it is not counted as
                // a silent rejection. `decisions` records the decision itself.
                if (opened.current) opened.current.decided = true;
              }}
            />
          </div>
        ) : null}
      </div>

      {waiting.length > 0 ? (
        <UndoToast message={dismissedMessage(waiting)} onUndo={undoDismiss} />
      ) : null}
    </div>
  );
}

/** The feed's one toast with a control in it, so not the network's Toast. */
function UndoToast({ message, onUndo }: { message: string; onUndo: () => void }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4"
    >
      <div className="pointer-events-auto flex min-w-0 max-w-full items-center gap-3 rounded-[10px] bg-foreground px-[18px] py-2.5 text-[13px] font-medium text-surface shadow-[0_12px_34px_rgba(60,40,20,.18)] motion-safe:animate-[wv-toast-in_220ms_ease-out]">
        <span className="min-w-0 truncate">{message}</span>
        <button
          type="button"
          onClick={onUndo}
          className="shrink-0 rounded-[3px] font-bold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-surface"
        >
          Undo
        </button>
      </div>
    </div>
  );
}

function FeedRow({
  group,
  today,
  compact,
  selected,
  onSelect,
  onDismiss,
}: {
  group: FeedGroup;
  today: string;
  /** Split view: drop the age column and shorten the meta beside the card. */
  compact: boolean;
  selected: boolean;
  onSelect: () => void;
  /** Absent outside the Inbox: there, nothing is waiting on a decision. */
  onDismiss?: () => void;
}) {
  const band = scoreBand(group.score);
  const salary = formatSalary(group.salary_min, group.salary_max, group.salary_currency, group.salary_period);
  const pay = salary === 'Not listed' ? 'No pay posted' : salary;
  const isNew = isNewToday(group.first_seen_at, today);

  // One meta line: company · pay · location. "No pay posted" is first-class,
  // not a gap. Location drops in the compact split view.
  const meta = [group.company, pay, compact ? null : group.location].filter(Boolean).join(' · ');

  return (
    // Beside the row, not inside it: a button can't hold another button.
    <div className="relative">
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className={cx(
          'flex w-full items-center gap-3 rounded-[12px] border bg-surface py-3 pl-[15px] text-left transition',
          onDismiss ? 'pr-[44px]' : 'pr-[15px]',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
          selected
            // Tint, not a heavy outline — the card beside it carries the emphasis.
            ? 'border-[#e6b898] bg-[#fdf5ef]'
            : 'border-border hover:border-border-strong hover:shadow-[0_1px_3px_rgba(60,40,20,.10)]',
        )}
      >
        <span
          aria-hidden="true"
          className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full bg-accent-soft text-[14px] font-bold text-accent-dark"
        >
          {group.company.charAt(0).toUpperCase()}
        </span>

        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold">{group.title}</span>
          <span className="block truncate text-[12px] text-muted">{meta}</span>
        </span>

        {/* Off on phones: beside the deny button it left no room for the title. */}
        {compact ? null : (
          <span className="hidden w-[86px] shrink-0 text-right sm:block">
            {isNew ? (
              <span className="block text-[11px] font-bold uppercase tracking-wide text-accent-dark">New</span>
            ) : null}
            <span className="block text-[11.5px] tabular-nums text-muted">
              {formatAgeShort(group.posted_at)}
            </span>
          </span>
        )}

        <span className={cx('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold', band.className)}>
          {band.label}
        </span>
        <span className="w-[30px] shrink-0 text-right text-[17px] font-bold tabular-nums">{group.score}</span>
      </button>

      {onDismiss ? (
        // Always shown, not on hover: phones have no hover. Tall enough to tap.
        <button
          type="button"
          onClick={onDismiss}
          title="Deny"
          aria-label={`Deny ${group.title} at ${group.company}`}
          className="absolute right-0.5 top-1/2 grid h-11 w-10 -translate-y-1/2 place-items-center rounded-[10px] text-[13px] text-muted transition hover:bg-bad-bg hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
        >
          <span aria-hidden="true">✕</span>
        </button>
      ) : null}
    </div>
  );
}

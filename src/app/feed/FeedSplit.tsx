'use client';

import { useCallback, useRef, useState } from 'react';
import { useTrack } from '@/lib/analytics/useTrack';
import { cx, scoreBand } from '@/components/ui';
import { formatSalary, formatAgeShort, isNewToday } from './format';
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
  const selected = selectedId ? (groups.find((g) => g.job_id === selectedId) ?? null) : null;
  const open = selected !== null;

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

  return (
    <div className="feed-split" data-open={open}>
      <div
        className={cx('feed-list-col flex flex-col gap-2.5', open ? 'hidden md:flex' : 'flex')}
      >
        {groups.map((group, index) => (
          <FeedRow
            key={group.job_id}
            group={group}
            today={today}
            compact={open}
            selected={group.job_id === selectedId}
            onSelect={() => openCard(group, index)}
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
    </div>
  );
}

function FeedRow({
  group,
  today,
  compact,
  selected,
  onSelect,
}: {
  group: FeedGroup;
  today: string;
  /** Split view: drop the age column and shorten the meta beside the card. */
  compact: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const band = scoreBand(group.score);
  const salary = formatSalary(group.salary_min, group.salary_max, group.salary_currency, group.salary_period);
  const pay = salary === 'Not listed' ? 'No pay posted' : salary;
  const isNew = isNewToday(group.first_seen_at, today);

  // One meta line: company · pay · location. "No pay posted" is first-class,
  // not a gap. Location drops in the compact split view, but a note that it
  // isn't one of their places, or can't be told, stays.
  const placeNote =
    group.place_fit === 'outside' ? 'not in your locations' : group.place_fit === 'unclear' ? 'location unclear' : null;
  const where = compact
    ? placeNote
    : group.location
      ? placeNote
        ? `${group.location} (${placeNote})`
        : group.location
      : placeNote;
  const meta = [group.company, pay, where].filter(Boolean).join(' · ');

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cx(
        'flex w-full items-center gap-3 rounded-[12px] border bg-surface px-[15px] py-3 text-left transition',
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

      {compact ? null : (
        <span className="w-[86px] shrink-0 text-right">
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
  );
}

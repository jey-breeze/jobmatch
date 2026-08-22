'use client';

import { useCallback, useRef, useState } from 'react';
import { useTrack } from '@/lib/analytics/useTrack';
import { cx, scoreBand } from '@/components/ui';
import { formatSalary } from './format';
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
}: {
  groups: FeedGroup[];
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
  selected,
  onSelect,
}: {
  group: FeedGroup;
  selected: boolean;
  onSelect: () => void;
}) {
  const band = scoreBand(group.score);
  const salary = formatSalary(group.salary_min, group.salary_max, group.salary_currency, group.salary_period);

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cx(
        'flex w-full items-center gap-3 rounded-2xl border bg-surface p-3 text-left transition',
        'shadow-[0_8px_24px_-18px_rgba(42,35,32,0.2)]',
        selected
          ? 'border-accent ring-2 ring-accent/25'
          : 'border-border/70 hover:border-[#e39a6e] hover:-translate-y-px',
      )}
    >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-base font-bold text-accent">
        {group.company.charAt(0).toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{group.title}</p>
        <p className="truncate text-xs text-muted">
          {group.company}
          {salary !== 'Not listed' ? ` · ${salary}` : ''}
        </p>
      </div>
      <span className={cx('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold', band.className)}>
        {band.label}
      </span>
      <span className="shrink-0 text-base font-bold tabular-nums">{group.score}</span>
    </button>
  );
}

'use client';

import { useCallback, useRef, useState } from 'react';
import { cx, scoreBand } from '@/components/ui';
import { formatSalary } from './format';
import type { FeedGroup } from './group';
import { DecisionCard } from './DecisionCard';
import { getJobDetail } from './actions';

/**
 * Feed master-detail. The list starts centered; selecting a row slides it left
 * and opens the full job in the detail pane (the existing JobCard, with all its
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
const PREFETCH_DWELL_MS = 400;

/**
 * Cap per mounted feed. The daily budget is enforced server-side regardless;
 * this stops one long browsing session from quietly eating it before the user
 * has opened anything.
 */
const MAX_PREFETCH = 12;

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
  candidate: { yearsExperience: number | null; educationLevel: string | null };
}) {
  const [selectedId, setSelectedId] = useState<string | null>(initialJobId ?? null);
  const prefetched = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const prefetch = useCallback((jobId: string) => {
    if (prefetched.current.has(jobId) || prefetched.current.size >= MAX_PREFETCH) return;
    if (timer.current) clearTimeout(timer.current);

    timer.current = setTimeout(() => {
      if (prefetched.current.has(jobId) || prefetched.current.size >= MAX_PREFETCH) return;
      prefetched.current.add(jobId);
      // Warms the detail the card actually reads — facts and signals. It no
      // longer prefetches the reformatted description: the card never shows
      // one, so paying for that LLM call on hover would be spend for a screen
      // the user cannot reach from here.
      void getJobDetail(jobId).catch(() => {});
    }, PREFETCH_DWELL_MS);
  }, []);

  const cancelPrefetch = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const selected = selectedId ? (groups.find((g) => g.job_id === selectedId) ?? null) : null;
  const open = selected !== null;

  return (
    <div className="feed-split" data-open={open}>
      <div
        className={cx('feed-list-col flex flex-col gap-2.5', open ? 'hidden md:flex' : 'flex')}
      >
        {groups.map((group) => (
          <FeedRow
            key={group.job_id}
            group={group}
            selected={group.job_id === selectedId}
            onSelect={() => setSelectedId(group.job_id)}
            onPrefetch={() => prefetch(group.job_id)}
            onCancelPrefetch={cancelPrefetch}
          />
        ))}
      </div>

      <div className={cx('feed-detail-pane min-w-0 overflow-hidden', open ? 'block' : 'hidden md:block')}>
        {selected ? (
          <div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
            >
              <span aria-hidden="true">←</span> Back to list
            </button>
            <DecisionCard key={selected.job_id} job={selected} candidate={candidate} />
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
  onPrefetch,
  onCancelPrefetch,
}: {
  group: FeedGroup;
  selected: boolean;
  onSelect: () => void;
  onPrefetch: () => void;
  onCancelPrefetch: () => void;
}) {
  const band = scoreBand(group.score);
  const salary = formatSalary(group.salary_min, group.salary_max, group.salary_currency, group.salary_period);

  return (
    <button
      type="button"
      onClick={onSelect}
      onMouseEnter={onPrefetch}
      onMouseLeave={onCancelPrefetch}
      // Keyboard users get the same head start when they tab to a row.
      onFocus={onPrefetch}
      onBlur={onCancelPrefetch}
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

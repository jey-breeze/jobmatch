'use client';

import { useState } from 'react';
import { cx, scoreBand } from '@/components/ui';
import { formatSalary } from './format';
import type { FeedGroup } from './group';
import { JobCard } from './JobCard';

/**
 * Feed master-detail. The list starts centered; selecting a row slides it left
 * and opens the full job in the detail pane (the existing JobCard, with all its
 * decision/apply logic). Selection is client state so the reflow animates
 * instantly off already-loaded data — no navigation, no fetch. On mobile the
 * detail replaces the list (a "Back to list" control returns).
 */
export function FeedSplit({ groups }: { groups: FeedGroup[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = selectedId ? (groups.find((g) => g.job_id === selectedId) ?? null) : null;
  const open = selected !== null;

  return (
    <div className="feed-split" data-open={open}>
      <div
        className={cx(
          'flex flex-col gap-2.5',
          open ? 'hidden md:flex' : 'mx-auto w-full max-w-3xl',
        )}
      >
        {groups.map((group) => (
          <FeedRow
            key={group.job_id}
            group={group}
            selected={group.job_id === selectedId}
            onSelect={() => setSelectedId(group.job_id)}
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
            <JobCard job={selected} />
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
  const salary = formatSalary(group.salary_min, group.salary_max, group.salary_currency);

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

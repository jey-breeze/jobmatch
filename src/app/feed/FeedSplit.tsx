'use client';

import { useCallback, useRef, useState } from 'react';
import { useTrack } from '@/lib/analytics/useTrack';
import { cx, scoreBand } from '@/components/ui';
import type { DenyReason } from '@/lib/types';
import { DenyReasonChips } from './DenyReasons';
import { useDeferredDeny } from './useDeferredDeny';
import { rangeBetween, selectionJobIds } from './selection';
import { formatSalary, formatAgeShort, isNewToday } from './format';
import type { FeedGroup } from './group';
import type { CandidateProfile } from './decision-card';
import { DecisionCard } from './DecisionCard';
import { addDreamCompany, removeDreamCompany } from '@/app/settings/profile/actions';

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
  groups: allGroups,
  candidate,
  initialJobId,
  today,
  selectable = true,
  dreamCompanyIds = [],
}: {
  groups: FeedGroup[];
  /** The person's dream companies, for the ★ on rows and the card's toggle. */
  dreamCompanyIds?: string[];
  /** Rows can be ticked and denied together. On for Inbox and Saved. */
  selectable?: boolean;
  /** Local YYYY-MM-DD, for the row's "New today" flag. */
  today: string;
  /**
   * Job to open on arrival, from `/feed?job=<id>`. Home's queue preview links
   * straight to a role, and without this the link landed on the list with
   * nothing selected — the reader would have to find the row again.
   */
  initialJobId?: string | null;
  /** Resume signal the requirements checklist compares against. */
  candidate: CandidateProfile;
}) {
  // Rows denied in bulk leave the list at once; the deny itself waits a few
  // seconds for Undo (useDeferredDeny), then the page refreshes without them.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const groups = hidden.size ? allGroups.filter((g) => !hidden.has(g.job_id)) : allGroups;

  // Dream companies change from the card's ☆ without a reload, so every row
  // and card agrees at once. The server keeps the list; a failed change is
  // put back and its message returned to the card.
  const [dream, setDream] = useState<ReadonlySet<string>>(() => new Set(dreamCompanyIds));
  const toggleDream = useCallback(
    async (companyId: string): Promise<string | null> => {
      const adding = !dream.has(companyId);
      const flip = (on: boolean) =>
        setDream((current) => {
          const next = new Set(current);
          if (on) next.add(companyId);
          else next.delete(companyId);
          return next;
        });
      flip(adding);
      const res = adding ? await addDreamCompany(companyId) : await removeDreamCompany({ companyId });
      if (res.ok) return null;
      flip(!adding);
      return res.error;
    },
    [dream],
  );

  const [selectedId, setSelectedId] = useState<string | null>(initialJobId ?? null);
  const selected = selectedId ? (groups.find((g) => g.job_id === selectedId) ?? null) : null;
  const open = selected !== null;

  // Ticked rows, by the row's own job id.
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const lastTicked = useRef<number | null>(null);
  const [reasons, setReasons] = useState<ReadonlySet<DenyReason>>(new Set());
  const [bulkError, setBulkError] = useState<string | null>(null);
  const bulk = useDeferredDeny({
    onFailed: (jobIds, message) => {
      if (jobIds.length) {
        const failed = new Set(jobIds);
        setHidden((h) => new Set([...h].filter((id) => !failed.has(id))));
      }
      setBulkError(message);
    },
  });
  const tickedGroups = groups.filter((g) => checked.has(g.job_id));

  function tick(index: number, on: boolean, range: boolean) {
    const ids =
      range && lastTicked.current !== null
        ? rangeBetween(groups, lastTicked.current, index).map((g) => g.job_id)
        : [groups[index].job_id];
    lastTicked.current = index;
    setChecked((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function denyTicked() {
    if (tickedGroups.length === 0) return;
    setBulkError(null);
    const rowIds = tickedGroups.map((g) => g.job_id);
    setHidden((h) => new Set([...h, ...rowIds]));
    if (selectedId && rowIds.includes(selectedId)) setSelectedId(null);
    bulk.start({
      // Every listing a row stands for: one role posted in several cities is
      // one row, and denying the row denies the role.
      jobIds: selectionJobIds(tickedGroups),
      label: tickedGroups.length === 1 ? '1 job' : `${tickedGroups.length} jobs`,
      reasons: [...reasons],
    });
    setChecked(new Set());
    setReasons(new Set());
    lastTicked.current = null;
  }

  function undoBulk() {
    const jobIds = new Set(bulk.undo());
    setHidden((h) => new Set([...h].filter((id) => !jobIds.has(id))));
  }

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
        {selectable ? (
          <SelectAllLine
            count={tickedGroups.length}
            total={groups.length}
            onToggleAll={(on) => {
              lastTicked.current = null;
              setChecked(on ? new Set(groups.map((g) => g.job_id)) : new Set());
            }}
          />
        ) : null}
        {/* After a bulk deny the bar is gone, so a failed save shows here. */}
        {bulkError ? (
          <p role="alert" className="m-0 text-[12.5px] text-danger">
            {bulkError}
          </p>
        ) : null}
        {groups.map((group, index) => (
          <div key={group.job_id} className="flex items-center gap-2">
            {selectable ? (
              <input
                type="checkbox"
                checked={checked.has(group.job_id)}
                onChange={(e) => {
                  const native = e.nativeEvent as MouseEvent;
                  tick(index, e.target.checked, native.shiftKey === true);
                }}
                aria-label={`Select ${group.title} at ${group.company}`}
                className="h-[18px] w-[18px] shrink-0 cursor-pointer accent-[var(--danger)]"
              />
            ) : null}
            <FeedRow
              group={group}
              today={today}
              compact={open}
              selected={group.job_id === selectedId}
              onSelect={() => openCard(group, index)}
              dream={Boolean(group.company_id && dream.has(group.company_id))}
            />
          </div>
        ))}
      </div>

      {selectable && tickedGroups.length > 0 ? (
        <BulkDenyBar
          count={tickedGroups.length}
          reasons={reasons}
          // On a phone the open card has its own bar at the bottom; the list
          // (and its selection) comes back with "Back to list".
          className={open ? 'hidden md:block' : undefined}
          onClear={() => {
            lastTicked.current = null;
            setChecked(new Set());
          }}
          onToggleReason={(reason) =>
            setReasons((current) => {
              const next = new Set(current);
              if (next.has(reason)) next.delete(reason);
              else next.add(reason);
              return next;
            })
          }
          onDeny={denyTicked}
        />
      ) : null}

      {bulk.pending ? (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-foreground px-4 py-2.5 text-[13px] text-background shadow-[0_6px_20px_-6px_rgba(42,35,32,.45)]"
        >
          <span>Denied {bulk.pending.label}.</span>
          <button
            type="button"
            onClick={undoBulk}
            className="rounded-[3px] font-bold underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-background"
          >
            Undo
          </button>
        </div>
      ) : null}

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
              dream={Boolean(selected.company_id && dream.has(selected.company_id))}
              onToggleDream={toggleDream}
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
  dream,
}: {
  group: FeedGroup;
  today: string;
  /** One of the person's dream companies: the company gets a ★. */
  dream: boolean;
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
  const meta = [dream ? `★ ${group.company}` : group.company, pay, where].filter(Boolean).join(' · ');

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cx(
        // min-w-0: beside the checkbox the row is a flex child, and without it
        // long titles push the row wider than a phone instead of truncating.
        'flex w-full min-w-0 items-center gap-3 rounded-[12px] border bg-surface px-[15px] py-3 text-left transition',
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
        // Off on phones, where the title needs the room next to the checkbox.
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
  );
}

/**
 * "Select all" above the rows. One line whatever is ticked, so ticking a row
 * never moves the rows under the pointer.
 */
function SelectAllLine({
  count,
  total,
  onToggleAll,
}: {
  count: number;
  total: number;
  onToggleAll: (on: boolean) => void;
}) {
  const all = count > 0 && count === total;
  return (
    <label className="flex cursor-pointer items-center gap-2 self-start py-0.5 text-[12.5px] font-semibold text-muted">
      <input
        type="checkbox"
        checked={all}
        ref={(el) => {
          if (el) el.indeterminate = count > 0 && !all;
        }}
        onChange={(e) => onToggleAll(e.target.checked)}
        className="h-[18px] w-[18px] cursor-pointer accent-[var(--danger)]"
      />
      {count > 0 ? <span className="text-foreground">{count} selected</span> : <span>Select all on this page</span>}
    </label>
  );
}

/**
 * The bulk actions, floating at the bottom of the screen while rows are
 * ticked: the optional reasons and the Deny button.
 */
function BulkDenyBar({
  count,
  reasons,
  className,
  onClear,
  onToggleReason,
  onDeny,
}: {
  count: number;
  reasons: ReadonlySet<DenyReason>;
  className?: string;
  onClear: () => void;
  onToggleReason: (reason: DenyReason) => void;
  onDeny: () => void;
}) {
  return (
    <div
      role="region"
      aria-label="Deny selected jobs"
      className={cx(
        'fixed inset-x-3 bottom-3 z-20 mx-auto max-w-[760px] rounded-[14px] border border-bad-line bg-surface px-4 py-3 shadow-[0_10px_30px_-10px_rgba(42,35,32,.45)]',
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-[13px] font-bold">{count} selected</span>
        <button
          type="button"
          onClick={onClear}
          className="rounded-[3px] text-[12.5px] font-semibold text-muted underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Clear
        </button>
        <button
          type="button"
          onClick={onDeny}
          className="ml-auto min-h-[38px] rounded-xl border border-danger/35 bg-transparent px-4 text-[13px] font-semibold text-danger transition duration-120 hover:bg-bad-bg active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Deny {count === 1 ? '1 job' : `${count} jobs`}
        </button>
      </div>
      <p className="m-0 mt-2 mb-1.5 text-[12px] text-muted">Why? Optional, and it helps Weavio skip jobs like these.</p>
      <DenyReasonChips selected={reasons} onToggle={onToggleReason} />
    </div>
  );
}

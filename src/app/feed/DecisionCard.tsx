'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { MatchRing, cx } from '@/components/ui';
import { CompanyMark } from '@/components/CompanyMark';
import type { DecisionAction, DenyReason, FeedStatus } from '@/lib/types';
import type { FeedGroup } from './group';
import { clearDecision, getJobDetail, recordDecision, type JobDetail } from './actions';
import {
  levelTile,
  metCount,
  payTile,
  pickDimensions,
  postedTile,
  requirementRows,
  whereTile,
  type FactTile,
  type CandidateProfile,
  type RequirementRow,
} from './decision-card';
import { DecisionCardSkeleton } from './DecisionCardSkeleton';
import { WATCH_OUT_LABEL } from './watch-outs';
import { useTrack } from '@/lib/analytics/useTrack';
import { announceApplyOpened, onJobApplied } from '@/lib/apply-check';
import { DenyReasonAsk, DenyUndo } from './DenyReasons';
import { RemoveAppliedAsk } from './RemoveAppliedAsk';
import { useDeferredDeny } from './useDeferredDeny';
import { EditJobButton } from './EditJobButton';
import { CAPTURED_ORIGIN } from '@/lib/types';

/**
 * The job decision card.
 *
 * A decision surface, not a posting: apply / save / deny in about thirty
 * seconds. The description is deliberately absent — the only route to the full
 * text is "Read full posting", which leaves for the employer's own page. That
 * is the point of the card, so there is no "show more" and no truncated prose
 * anywhere in it.
 *
 * Section order is fixed and pay leads, because pay is the most common reason
 * a role is ruled out and burying it wastes the reader's time.
 */
export function DecisionCard({
  job,
  candidate,
  onDecided,
  dream = false,
  onToggleDream,
}: {
  job: FeedGroup;
  /** What the résumé brings, for the requirements checklist. */
  candidate: CandidateProfile;
  /** The company is one of the person's dream companies. */
  dream?: boolean;
  /** Adds or removes the company; resolves to an error message, or null. */
  onToggleDream?: (companyId: string) => Promise<string | null>;
  /** Fired once a decision is written, or the user leaves for the posting to
   *  apply, so the caller can tell a considered card from one that was closed
   *  in silence. */
  onDecided?: (action: DecisionAction) => void;
}) {
  const [detail, setDetail] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<FeedStatus>(job.status);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  // Bumped after Edit details saves, so the card reads the edited job again.
  const [edits, setEdits] = useState(0);

  // FeedSplit keys this on job_id, so selecting another job remounts it and
  // this refetches. No reset needed.
  useEffect(() => {
    let alive = true;
    getJobDetail(job.job_id)
      .then((d) => {
        if (alive) setDetail(d);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
    // job.score too: when the feed refreshes after a background rescore, the
    // checklist and the number are read again together.
  }, [job.job_id, job.score, edits]);

  // "Did you apply?" is answered outside this card; show the answer here.
  useEffect(() => onJobApplied(job.job_id, () => setStatus('applied')), [job.job_id]);

  // The status before a deny, to go back to on Undo or a failed save.
  const beforeDeny = useRef<FeedStatus>(job.status);
  // Deny asks why first; nothing is denied while the question is open.
  const [asking, setAsking] = useState(false);
  const [deniedFor, setDeniedFor] = useState<DenyReason | null>(null);
  const deny = useDeferredDeny({
    onFailed: (jobIds, message) => {
      if (jobIds.length) setStatus(beforeDeny.current);
      setError(message);
    },
  });

  /** The answer to "Why deny this job?": a reason, or none. */
  function confirmDeny(reason: DenyReason | null) {
    setAsking(false);
    setError(null);
    beforeDeny.current = status;
    setStatus('deny');
    setDeniedFor(reason);
    // Saved after a few seconds, so there's time to undo it (useDeferredDeny).
    deny.start({ jobIds: [job.job_id], label: 'this job', reasons: reason ? [reason] : [] });
    onDecided?.('deny');
  }

  function decide(action: DecisionAction, next: FeedStatus) {
    setError(null);
    if (action === 'deny') {
      setAskingRemove(false);
      setAsking((open) => !open);
      return;
    }
    setAsking(false);
    const previous = status;
    setStatus(next); // optimistic; reverted below if the write fails
    // Save or apply replaces a deny still waiting: it never gets written.
    deny.undo();
    startTransition(async () => {
      const res = await recordDecision(job.job_id, action, [], '');
      if (res?.error) {
        setStatus(previous);
        setError(res.error);
        return;
      }
      onDecided?.(action);
    });
  }

  // "Remove from Applied" asks first; un-saving doesn't.
  const [askingRemove, setAskingRemove] = useState(false);

  /** Takes back a save or an apply: the job goes back to the inbox. */
  function clear(from: 'save' | 'applied') {
    setError(null);
    setAsking(false);
    setAskingRemove(false);
    const previous = status;
    setStatus('pending'); // optimistic; put back below if nothing changed
    startTransition(async () => {
      const res = await clearDecision(job.job_id, from);
      if (!res.cleared) setStatus(previous);
      if (res.error) setError(res.error);
    });
  }

  if (loading) return <DecisionCardSkeleton />;

  return (
    <DecisionCardView
      job={job}
      detail={detail}
      candidate={candidate}
      status={status}
      pending={isPending}
      error={error}
      askingWhy={asking}
      onDenyReason={confirmDeny}
      onCancelDeny={() => setAsking(false)}
      denyWaiting={deny.pending !== null}
      deniedFor={deniedFor}
      onUndoDeny={() => {
        deny.undo();
        setStatus(beforeDeny.current);
      }}
      onDecide={decide}
      onClear={clear}
      askingRemove={askingRemove}
      onAskRemove={() => {
        setAsking(false);
        setAskingRemove((open) => !open);
      }}
      onCancelRemove={() => setAskingRemove(false)}
      onApply={() => onDecided?.('applied')}
      editSlot={
        // Only jobs the person saved from a page or added by hand; the button
        // itself says when one is shared with someone else.
        job.source_type === CAPTURED_ORIGIN ? (
          <EditJobButton jobId={job.job_id} onSaved={() => setEdits((n) => n + 1)} />
        ) : undefined
      }
      dream={dream}
      onToggleDream={
        job.company_id && onToggleDream
          ? () => {
              const companyId = job.company_id;
              if (!companyId) return;
              setError(null);
              void onToggleDream(companyId).then((message) => {
                if (message) setError(message);
              });
            }
          : undefined
      }
    />
  );
}

/**
 * The card itself, with no data fetching.
 *
 * Split from the fetch so the layout can be rendered from fixtures — every
 * content state the handoff specifies (pay posted, pay absent, no watch-outs)
 * depends on data the live feed may not have on hand, and a design at this
 * fidelity has to be looked at, not just typechecked.
 */
export function DecisionCardView({
  job,
  detail,
  candidate,
  status,
  pending,
  error,
  askingWhy = false,
  onDenyReason,
  onCancelDeny,
  denyWaiting = false,
  deniedFor = null,
  onUndoDeny,
  onDecide,
  onClear,
  askingRemove = false,
  onAskRemove,
  onCancelRemove,
  onApply,
  dream = false,
  onToggleDream,
  editSlot,
}: {
  job: FeedGroup;
  detail: JobDetail | null;
  /** Edit details, for a job the person saved or added themselves. */
  editSlot?: React.ReactNode;
  /** The company is one of the person's dream companies. */
  dream?: boolean;
  /** Adds or removes the company. Absent where the job has no company record. */
  onToggleDream?: () => void;
  candidate: CandidateProfile;
  status: FeedStatus;
  pending: boolean;
  error: string | null;
  /** Deny was clicked: ask why before denying. */
  askingWhy?: boolean;
  /** Deny with this reason, or with none. */
  onDenyReason?: (reason: DenyReason | null) => void;
  onCancelDeny?: () => void;
  /** A deny is waiting to be saved: show what was recorded, and Undo. */
  denyWaiting?: boolean;
  deniedFor?: DenyReason | null;
  onUndoDeny?: () => void;
  onDecide: (action: DecisionAction, next: FeedStatus) => void;
  /** Takes back a save ("Saved" clicked again) or an apply ("Remove from Applied"). */
  onClear?: (from: 'save' | 'applied') => void;
  /** "Applied" was clicked: ask before removing the job from Applied. */
  askingRemove?: boolean;
  onAskRemove?: () => void;
  onCancelRemove?: () => void;
  onApply: () => void;
}) {
  const track = useTrack();
  const facts = detail?.facts ?? null;
  // The title goes in so a years ask that names no field is checked against
  // the job's field, the same way the score's experience bar is.
  const rows = requirementRows(
    facts ? { ...facts, jobTitle: job.title } : null,
    candidate,
    detail?.requirements ?? [],
    detail?.verdicts ?? [],
  );
  const { met, total } = metCount(rows);
  const dims = pickDimensions(detail?.signals?.features ?? null);
  const flags = facts?.dealbreakerFlags ?? [];

  const tiles: FactTile[] = [
    payTile(job.salary_min, job.salary_max, job.salary_currency, job.salary_period),
    whereTile(job.location, job.remote_mode, job.place_fit),
    levelTile(facts?.seniorityLevel ?? null, facts?.yearsExperienceMin ?? null),
    postedTile(job.posted_at),
  ];

  const saved = status === 'save';
  const applied = status === 'applied';

  return (
    <article
      className="jd-enter mx-auto min-h-dvh w-full rounded-none border-0 bg-surface px-[18px] pb-[84px] pt-4 md:min-h-0 md:max-w-[560px] md:rounded-2xl md:border md:border-border md:px-7 md:pb-6 md:pt-[26px] md:shadow-[0_1px_2px_rgba(42,35,32,.04),0_12px_28px_-16px_rgba(42,35,32,.18)]"
      aria-labelledby={`jd-title-${job.job_id}`}
    >
      <header className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h2
            id={`jd-title-${job.job_id}`}
            className="m-0 mb-[3px] text-[19px] font-bold leading-[1.25] md:text-[20px]"
          >
            {job.title}
          </h2>
          {/*
            TODO(data): the handoff's meta line reads
            "OpenLoop · telehealth · 201–500 people · Series B". Industry,
            headcount and funding stage exist nowhere — `companies` stores ATS
            routing only. Rendering the company alone rather than inventing
            three facts; the rest appears here once company enrichment lands.
          */}
          <p className="m-0 flex items-center gap-[7px] text-[13px] text-muted">
            <CompanyMark name={job.company} size={20} />
            <span>
              <b className="font-bold text-foreground">{job.company}</b>
              {job.variantCount > 1 ? ` · ${job.variantCount} listings` : null}
            </span>
            {onToggleDream ? (
              <button
                type="button"
                onClick={onToggleDream}
                aria-pressed={dream}
                aria-label={dream ? `Remove ${job.company} from dream companies` : `Add ${job.company} to dream companies`}
                title={dream ? 'One of your dream companies' : 'Add to dream companies'}
                className={cx(
                  'inline-flex items-center gap-1 rounded-full border px-2 py-[1px] text-[11.5px] font-semibold transition duration-120',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground',
                  dream
                    ? 'border-accent bg-accent-soft text-accent-dark'
                    : 'border-border text-muted hover:border-accent hover:text-accent-dark',
                )}
              >
                <span aria-hidden="true">{dream ? '★' : '☆'}</span>
                Dream company
              </button>
            ) : null}
          </p>
          {editSlot ? <div className="mt-2 flex flex-wrap items-center gap-2">{editSlot}</div> : null}
        </div>
        {/* The score read with the checklist below, so the two always match.
            The feed's own copy can be from before this posting was read. */}
        <MatchRing score={detail?.score ?? job.score} size={68} band />
      </header>

      <div className="mt-[18px] grid grid-cols-2 gap-2 md:grid-cols-[1.2fr_.95fr_.95fr_.9fr]">
        {tiles.map((tile) => (
          <Tile key={tile.label} tile={tile} />
        ))}
      </div>

      {/* Omitted rather than skeletoned when absent: the feed reads the page's
          descriptions on arrival, so by the time a card opens this is usually
          there, and a placeholder for the rare miss would flash on every
          card. */}
      {detail?.synopsis ? (
        <p className="mt-3.5 rounded-xl bg-accent-soft px-[15px] py-3 text-[13.5px] leading-[1.55] text-ink-2 [text-wrap:pretty]">
          <b className="font-bold text-foreground">In one line:</b> {detail.synopsis}
        </p>
      ) : null}

      <SectionHeader title="The ask, against your profile">
        {total > 0 ? (
          <span className="font-bold text-success">
            {met} of {total} met
          </span>
        ) : null}
      </SectionHeader>
      {rows.length > 0 ? (
        <div className="flex flex-col">
          {rows.map((row, i) => (
            <Requirement key={row.label} row={row} first={i === 0} />
          ))}
        </div>
      ) : (
        <p className="text-[13.5px] text-muted">
          This posting doesn&rsquo;t state its requirements in a way we can check.
        </p>
      )}

      <SectionHeader title="Watch-outs" />
      <div className="flex flex-wrap gap-2">
        {flags.length > 0 ? (
          flags.map((flag) => (
            <span
              key={flag}
              className="inline-flex items-center gap-1.5 rounded-[9px] border border-warn-line bg-warn-bg px-[11px] py-[5px] text-[12.5px] font-semibold text-warn-ink"
            >
              <span aria-hidden="true">⚠</span>
              {WATCH_OUT_LABEL[flag] ?? flag}
            </span>
          ))
        ) : (
          // Renders even when empty: "we looked and found nothing" is the
          // reassurance, and a section that vanishes reads as one we skipped.
          <span className="inline-flex items-center gap-1.5 rounded-[9px] border border-success/35 bg-ok-bg px-[11px] py-[5px] text-[12.5px] font-semibold text-success">
            <span aria-hidden="true">✓</span> None found
          </span>
        )}
      </div>

      {dims.length > 0 ? (
        <>
          <SectionHeader title="Why it ranked here">
            <span>
              weakest: {dims.find((d) => d.weakest)?.label.toLowerCase()}{' '}
              {dims.find((d) => d.weakest)?.value}
            </span>
          </SectionHeader>
          <div className="grid grid-cols-1 gap-x-[18px] gap-y-2 md:grid-cols-2">
            {dims.map((d) => (
              <div key={d.label}>
                <div className="mb-[3px] flex text-[12px] text-muted">
                  <span>{d.label}</span>
                  <b
                    className={cx(
                      'ml-auto font-bold tabular-nums',
                      d.weakest ? 'text-warning-ink' : 'text-foreground',
                    )}
                  >
                    {d.value}
                  </b>
                </div>
                <div className="h-[5px] overflow-hidden rounded-full bg-hairline">
                  <span
                    className={cx(
                      'block h-full rounded-full transition-[width] duration-240 ease-[cubic-bezier(0.2,0.6,0.35,1)]',
                      d.weakest ? 'bg-warning' : 'bg-accent',
                    )}
                    style={{ width: `${d.value}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {error ? <p className="mt-4 text-[13px] text-danger">{error}</p> : null}

      {/* Mobile: the link leaves the docked row so it stays three buttons wide. */}
      <p className="mt-[18px] text-[12.5px] text-muted md:hidden">
        <PostingLink url={job.url} jobId={job.job_id} score={job.score ?? 0} />
      </p>

      <div className="fixed inset-x-0 bottom-0 z-10 flex flex-wrap items-center gap-2 border-t border-border bg-surface px-[18px] pb-[calc(10px+env(safe-area-inset-bottom))] pt-[10px] shadow-[0_-6px_20px_-12px_rgba(42,35,32,.3)] md:static md:mt-[22px] md:border-0 md:border-t md:px-0 md:pb-0 md:pt-[18px] md:shadow-none">
        {askingRemove && onClear && onCancelRemove ? (
          <RemoveAppliedAsk onRemove={() => onClear('applied')} onCancel={onCancelRemove} />
        ) : null}
        {askingWhy && onDenyReason && onCancelDeny ? (
          <DenyReasonAsk onPick={onDenyReason} onSkip={() => onDenyReason(null)} onCancel={onCancelDeny} />
        ) : null}
        {denyWaiting && onUndoDeny ? (
          <DenyUndo
            reason={deniedFor}
            onUndo={onUndoDeny}
            dreamCompany={dream ? job.company : undefined}
            onRemoveDream={dream ? onToggleDream : undefined}
          />
        ) : null}
        <a
          href={job.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => {
            // Nothing is decided yet: whether they applied is theirs to say
            // when they come back. See lib/apply-check.ts.
            track('job_url_opened', { job_id: job.job_id, score: job.score ?? 0 });
            if (status !== 'applied') {
              announceApplyOpened({ jobId: job.job_id, title: job.title, company: job.company });
            }
            onApply();
          }}
          className="flex min-h-[44px] flex-[1.4] items-center justify-center rounded-xl bg-[linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] px-5 py-[10px] text-[13.5px] font-bold text-accent-fg shadow-[0_1px_2px_rgba(42,35,32,.15)] transition duration-120 hover:brightness-105 active:translate-y-px active:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground md:min-h-0 md:flex-none"
        >
          Apply ↗
        </a>
        {applied && onAskRemove ? (
          // An applied job can't be saved; this is where it leaves Applied.
          <button
            type="button"
            disabled={pending}
            aria-expanded={askingRemove}
            onClick={onAskRemove}
            className="min-h-[44px] flex-1 rounded-xl border border-accent bg-accent-soft px-4 py-[9px] text-[13.5px] font-semibold text-bad-ink transition duration-120 active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:opacity-50 md:min-h-0 md:flex-none"
          >
            Applied ✓
          </button>
        ) : (
          <button
            type="button"
            disabled={pending}
            aria-pressed={saved}
            onClick={() => (saved && onClear ? onClear('save') : onDecide('save', 'save'))}
            className={cx(
              'min-h-[44px] flex-1 rounded-xl border px-4 py-[9px] text-[13.5px] font-semibold transition duration-120 active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:opacity-50 md:min-h-0 md:flex-none',
              saved
                ? 'border-accent bg-accent-soft text-bad-ink'
                : 'border-border bg-surface text-foreground hover:bg-background',
            )}
          >
            {saved ? 'Saved' : 'Save'}
          </button>
        )}
        <button
          type="button"
          disabled={pending || status === 'deny'}
          aria-expanded={askingWhy}
          onClick={() => onDecide('deny', 'deny')}
          className="min-h-[44px] flex-1 rounded-xl border border-danger/35 bg-transparent px-4 py-[9px] text-[13.5px] font-semibold text-danger transition duration-120 hover:bg-bad-bg active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:opacity-50 md:min-h-0 md:flex-none"
        >
          {status === 'deny' ? 'Denied' : 'Deny'}
        </button>
        <span className="ml-auto hidden text-[12px] text-muted md:inline">
          <PostingLink url={job.url} jobId={job.job_id} score={job.score ?? 0} />
        </span>
      </div>
    </article>
  );
}

/**
 * Reading the posting at the source.
 *
 * Tracked because it is the strongest intent we can see short of applying, and
 * it leaves no other trace. The Apply button next to it sends the same event.
 */
function PostingLink({ url, jobId, score }: { url: string; jobId: string; score: number }) {
  const track = useTrack();
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => track('job_url_opened', { job_id: jobId, score })}
      className="rounded-[3px] font-bold text-bad-ink hover:text-accent hover:underline hover:underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
    >
      Read full posting ↗
    </a>
  );
}

function SectionHeader({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-2 mt-[22px] flex items-baseline gap-2">
      <h4 className="m-0 text-[11px] font-bold uppercase tracking-[0.07em] text-muted">
        {title}
      </h4>
      {children ? <span className="ml-auto text-[12px] text-muted">{children}</span> : null}
    </div>
  );
}

function Tile({ tile }: { tile: FactTile }) {
  return (
    <div
      className={cx(
        'rounded-xl border px-3 pb-[10px] pt-[9px]',
        tile.missing
          ? // Dashed, not the danger fill: absent is not an error.
            'border-dashed border-bad-line bg-bad-bg'
          : 'border-transparent bg-tile',
      )}
    >
      <div
        className={cx(
          'mb-0.5 text-[10px] font-bold uppercase tracking-[0.07em]',
          tile.missing ? 'text-bad-ink' : 'text-muted',
        )}
      >
        {tile.label}
      </div>
      <div
        className={cx(
          'whitespace-nowrap font-bold leading-[1.3]',
          tile.long ? 'text-[13px] tracking-[-0.01em]' : 'text-[13.5px]',
          tile.missing ? 'text-bad-ink' : 'text-foreground',
        )}
      >
        {tile.value}
      </div>
    </div>
  );
}

const MARK: Record<RequirementRow['status'], { glyph: string; className: string }> = {
  met: { glyph: '✓', className: 'bg-ok-bg text-success' },
  // The heaviest mark on the card, deliberately: a hard miss should stop the eye.
  unmet: { glyph: '✕', className: 'bg-danger text-white' },
  unknown: { glyph: '?', className: 'border-[1.5px] border-dashed border-muted text-muted' },
};

function Requirement({ row, first }: { row: RequirementRow; first: boolean }) {
  const mark = MARK[row.status];
  return (
    <div
      className={cx(
        'flex items-start gap-[10px] py-2 text-[13.5px]',
        first ? '' : 'border-t border-hairline',
      )}
    >
      <span
        aria-hidden="true"
        className={cx(
          'mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold',
          mark.className,
        )}
      >
        {mark.glyph}
      </span>
      {/* The status lives in the text, not only the colour and glyph. */}
      <span className={cx(row.status === 'met' ? '' : 'font-semibold')}>
        <span className="sr-only">
          {row.status === 'met' ? 'Met: ' : row.status === 'unmet' ? 'Not met: ' : 'Unknown: '}
        </span>
        {row.label}
        {row.degree ? <DegreeDetail degree={row.degree} /> : null}
        {row.reason ? (
          <span className="block text-[12px] font-normal text-muted">{row.reason}</span>
        ) : null}
      </span>
    </div>
  );
}

const PART: Record<'met' | 'unmet' | 'unknown', { glyph: string; word: string; className: string }> = {
  met: { glyph: '✓', word: 'matches', className: 'text-success' },
  unmet: { glyph: '✕', word: "doesn't match", className: 'text-danger' },
  unknown: { glyph: '?', word: "can't tell", className: 'text-muted' },
};

/**
 * Under a degree row: the résumé degree it was judged against, then level and
 * specialty checked separately, so it's clear which part missed.
 */
function DegreeDetail({ degree }: { degree: NonNullable<RequirementRow['degree']> }) {
  const parts: { name: string; result: 'met' | 'unmet' | 'unknown' }[] = [];
  if (degree.level) parts.push({ name: 'Level', result: degree.level });
  if (degree.field) parts.push({ name: degree.related ? 'Specialty (related)' : 'Specialty', result: degree.field });
  return (
    <span className="mt-0.5 block text-[12px] font-normal">
      <span className="text-muted">You have: </span>
      <span className="text-foreground">{degree.have ?? 'no degree found on your résumé'}</span>
      {parts.length > 0 ? (
        <span className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
          {parts.map((p) => {
            const look = PART[p.result];
            return (
              <span key={p.name} className={cx('font-semibold', look.className)}>
                <span aria-hidden="true">{look.glyph} </span>
                {p.name}
                <span className="sr-only"> {look.word}</span>
              </span>
            );
          })}
        </span>
      ) : null}
    </span>
  );
}

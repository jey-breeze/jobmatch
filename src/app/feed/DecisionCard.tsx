'use client';

import { useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { MatchRing, cx } from '@/components/ui';
import { CompanyMark } from '@/components/CompanyMark';
import type { DecisionAction, FeedStatus } from '@/lib/types';
import type { FeedGroup } from './group';
import { getJobDetail, recordDecision, type JobDetail } from './actions';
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
}: {
  job: FeedGroup;
  /** What the résumé brings, for the requirements checklist. */
  candidate: CandidateProfile;
  /** Fired once a decision is actually written, so the caller can tell a
   *  considered card from one that was closed in silence. */
  onDecided?: (action: DecisionAction) => void;
}) {
  const [detail, setDetail] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<FeedStatus>(job.status);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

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
  }, [job.job_id]);

  function decide(action: DecisionAction, next: FeedStatus) {
    setError(null);
    const previous = status;
    setStatus(next); // optimistic; reverted below if the write fails
    startTransition(async () => {
      // No reason tags or notes from this card — the decision is the signal,
      // and the old pane's reason form was one more thing to dismiss. The
      // tagged path still exists for the list view.
      const res = await recordDecision(job.job_id, action, [], '');
      if (res?.error) {
        setStatus(previous);
        setError(res.error);
        return;
      }
      onDecided?.(action);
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
      onDecide={decide}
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
  onDecide,
}: {
  job: FeedGroup;
  detail: JobDetail | null;
  candidate: CandidateProfile;
  status: FeedStatus;
  pending: boolean;
  error: string | null;
  onDecide: (action: DecisionAction, next: FeedStatus) => void;
}) {
  const facts = detail?.facts ?? null;
  const rows = requirementRows(facts, candidate, detail?.requirements ?? [], detail?.verdicts ?? []);
  const { met, total } = metCount(rows);
  const dims = pickDimensions(detail?.signals?.features ?? null);
  const flags = facts?.dealbreakerFlags ?? [];

  const tiles: FactTile[] = [
    payTile(job.salary_min, job.salary_max, job.salary_currency, job.salary_period),
    whereTile(job.location, job.remote_mode),
    levelTile(facts?.seniorityLevel ?? null, facts?.yearsExperienceMin ?? null),
    postedTile(job.posted_at),
  ];

  const saved = status === 'save';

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
          </p>
        </div>
        <MatchRing score={job.score} size={68} band />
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

      {/* Mobile: the note leaves the docked row so it stays three buttons wide. */}
      <p className="mt-[18px] text-[12.5px] text-muted md:hidden">
        <PostingLink url={job.url} jobId={job.job_id} score={job.score ?? 0} /> · ~30s here vs 3–5 min there
        {' · '}
        <Link
          href={`/studio/resume?job_id=${job.job_id}`}
          className="rounded-[3px] font-bold text-accent hover:underline hover:underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Tailor resume
        </Link>
        {' · '}
        <Link
          href={`/studio/coach?job_id=${job.job_id}`}
          className="rounded-[3px] font-bold text-accent hover:underline hover:underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Practice interview
        </Link>
      </p>

      <div className="fixed inset-x-0 bottom-0 z-10 flex flex-wrap items-center gap-2 border-t border-border bg-surface px-[18px] pb-[calc(10px+env(safe-area-inset-bottom))] pt-[10px] shadow-[0_-6px_20px_-12px_rgba(42,35,32,.3)] md:static md:mt-[22px] md:border-0 md:border-t md:px-0 md:pb-0 md:pt-[18px] md:shadow-none">
        <a
          href={job.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onDecide('applied', 'applied')}
          className="flex min-h-[44px] flex-[1.4] items-center justify-center rounded-xl bg-[linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] px-5 py-[10px] text-[13.5px] font-bold text-accent-fg shadow-[0_1px_2px_rgba(42,35,32,.15)] transition duration-120 hover:brightness-105 active:translate-y-px active:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground md:min-h-0 md:flex-none"
        >
          Apply ↗
        </a>
        <button
          type="button"
          disabled={pending}
          aria-pressed={saved}
          onClick={() => onDecide('save', saved ? 'pending' : 'save')}
          className={cx(
            'min-h-[44px] flex-1 rounded-xl border px-4 py-[9px] text-[13.5px] font-semibold transition duration-120 active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:opacity-50 md:min-h-0 md:flex-none',
            saved
              ? 'border-accent bg-accent-soft text-bad-ink'
              : 'border-border bg-surface text-foreground hover:bg-background',
          )}
        >
          {saved ? 'Saved' : 'Save'}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => onDecide('deny', 'deny')}
          className="min-h-[44px] flex-1 rounded-xl border border-danger/35 bg-transparent px-4 py-[9px] text-[13.5px] font-semibold text-danger transition duration-120 hover:bg-bad-bg active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:opacity-50 md:min-h-0 md:flex-none"
        >
          Deny
        </button>
        <span className="ml-auto hidden text-[12px] text-muted md:inline">
          <PostingLink url={job.url} jobId={job.job_id} score={job.score ?? 0} /> · ~30s here vs 3–5 min there
          {' · '}
          <Link
            href={`/studio/resume?job_id=${job.job_id}`}
            className="rounded-[3px] font-bold text-accent hover:underline hover:underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            Tailor resume
          </Link>
          {' · '}
          <Link
            href={`/studio/coach?job_id=${job.job_id}`}
            className="rounded-[3px] font-bold text-accent hover:underline hover:underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            Practice interview
          </Link>
        </span>
      </div>
    </article>
  );
}

/**
 * Reading the posting at the source.
 *
 * Tracked because it is the strongest intent we can see short of applying, and
 * it is the only one that leaves no other trace — the Apply button next to it
 * writes a decision, so that one needs no event of its own.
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
        {row.reason ? (
          <span className="block text-[12px] font-normal text-muted">{row.reason}</span>
        ) : null}
      </span>
    </div>
  );
}

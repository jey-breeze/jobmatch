'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { Alert, Button, Card, MatchRing, cx, scoreBand } from '@/components/ui';
import type { DecisionAction, DescriptionSection, FeedStatus } from '@/lib/types';
import type { FeedGroup } from './group';
import {
  getFormattedDescription,
  getJobDetail,
  recordDecision,
  type JobDetail,
} from './actions';
import { formatAge, formatSalary } from './format';
import { JobDescription } from './JobDescription';
import { JobFacts } from './JobFacts';
import { REASON_TAGS } from './reason-tags';

const STATUS_LABEL: Record<FeedStatus, string> = {
  pending: 'Pending',
  approve: 'Approved',
  save: 'Saved',
  applied: 'Applied',
  deny: 'Denied',
};

const STATUS_TONE: Record<FeedStatus, string> = {
  pending: 'bg-border/60 text-muted',
  approve: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  save: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  applied: 'bg-accent/15 text-accent',
  deny: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300',
};

const REMOTE_LABEL: Record<string, string> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'Onsite',
};

export function JobCard({ job }: { job: FeedGroup }) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<DecisionAction | null>(null);
  const [isPending, startTransition] = useTransition();

  // The feed list omits the heavy `signals` + `description` columns; fetch them
  // once here, when this job's detail opens. JobCard is keyed on job_id by
  // FeedSplit, so this remounts (and refetches) whenever the selection changes.
  const [detail, setDetail] = useState<JobDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(true);
  // The reformatted description arrives separately — it takes seconds, and
  // nothing else in the pane should wait on it.
  const [sections, setSections] = useState<DescriptionSection[] | null>(null);
  const [sectionsPending, setSectionsPending] = useState(false);

  useEffect(() => {
    // No reset needed here: FeedSplit keys this component on job_id, so
    // selecting a different job remounts it with fresh state.
    let active = true;

    getJobDetail(job.job_id).then((res) => {
      if (!active) return;
      setDetail(res);
      setDetailLoading(false);

      if (res.sections) {
        // Already cached — no second round trip.
        setSections(res.sections);
        return;
      }
      if (!res.raw) return;

      // Not cached: ask for it in the background while the user reads the raw
      // text. If it never arrives, the raw text is a perfectly good outcome.
      setSectionsPending(true);
      getFormattedDescription(job.job_id)
        .then((s) => {
          if (active) setSections(s);
        })
        .finally(() => {
          if (active) setSectionsPending(false);
        });
    });

    return () => {
      active = false;
    };
  }, [job.job_id]);

  // Apply confirmation: clicking "Apply" only opens the listing (new tab) —
  // it no longer auto-records the decision. `awaitingConfirm` tracks that
  // this card is the one that was clicked; the window `focus` listener
  // (fires when the user comes back from the new tab) then shows a "did you
  // apply?" prompt, and `showPrompt` keeps it visible across any further
  // focus events until the user actually answers.
  const awaitingConfirm = useRef(false);
  const [showApplyPrompt, setShowApplyPrompt] = useState(false);

  useEffect(() => {
    function onFocus() {
      if (awaitingConfirm.current) setShowApplyPrompt(true);
    }
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const age = formatAge(job.posted_at);
  // "Date unknown" reads wrong with a "Posted" prefix; only label real ages.
  const postedLabel = age === 'Date unknown' ? age : `Posted ${age}`;

  const explanations = detail?.signals?.explanations ?? [];
  const dealbreakers = detail?.signals?.dealbreakers_hit ?? [];
  const band = scoreBand(job.score);
  // Top strengths become chips (label is the part of the note before the colon).
  const strengthChips = explanations
    .filter((e) => e.value >= 0.75)
    .slice(0, 4)
    .map((e) => e.note.split(':')[0].trim());

  function toggleTag(key: string) {
    setSelectedTags((prev) =>
      prev.includes(key) ? prev.filter((t) => t !== key) : [...prev, key],
    );
  }

  function act(action: DecisionAction) {
    setError(null);
    setLastAction(action);
    startTransition(async () => {
      const result = await recordDecision(job.job_id, action, selectedTags, notes);
      if (result.error) {
        setError(result.error);
      } else {
        setSelectedTags([]);
        setNotes('');
        setDetailsOpen(false);
      }
    });
  }

  function onApplyClick() {
    // The anchor's target="_blank" handles opening the listing. The decision
    // is no longer recorded here — only once the user confirms, after coming
    // back, that they actually applied.
    awaitingConfirm.current = true;
    setShowApplyPrompt(false);
  }

  function confirmApplied() {
    awaitingConfirm.current = false;
    setShowApplyPrompt(false);
    act('applied');
  }

  function dismissApplyPrompt() {
    awaitingConfirm.current = false;
    setShowApplyPrompt(false);
  }

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent/15 text-xl font-bold text-accent">
            {job.company.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold leading-tight">{job.title}</h3>
              {job.status !== 'pending' ? (
                <span
                  className={cx(
                    'shrink-0 rounded-full px-2 py-0.5 text-xs font-medium',
                    STATUS_TONE[job.status],
                  )}
                >
                  {STATUS_LABEL[job.status]}
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-sm text-muted">
              {job.company}
              {job.location ? ` · ${job.location}` : ''}
              {job.remote_mode ? ` · ${REMOTE_LABEL[job.remote_mode] ?? job.remote_mode}` : ''}
            </p>
            {job.variantCount > 1 ? (
              <p className="mt-0.5 truncate text-xs text-muted" title={job.variantLocations.join(', ')}>
                + {job.variantCount - 1} more{' '}
                {job.variantCount === 2 ? 'location' : 'locations'}
                {job.variantLocations.length > 0
                  ? `: ${job.variantLocations.slice(0, 3).join(', ')}${
                      job.variantLocations.length > 3 ? '…' : ''
                    }`
                  : ''}
              </p>
            ) : null}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-center gap-1">
          <MatchRing score={job.score} size={66} />
          <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-semibold', band.className)}>
            {band.label}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs">
        {job.remote_mode || job.location ? (
          <span className="inline-flex items-center rounded-full bg-background px-2.5 py-1 font-medium">
            {job.remote_mode ? (REMOTE_LABEL[job.remote_mode] ?? job.remote_mode) : ''}
            {job.remote_mode && job.location ? ' · ' : ''}
            {job.location ?? ''}
          </span>
        ) : null}
        <span className="inline-flex items-center rounded-full bg-background px-2.5 py-1 font-medium">
          {formatSalary(job.salary_min, job.salary_max, job.salary_currency, job.salary_period)}
        </span>
        <span className="inline-flex items-center rounded-full bg-background px-2.5 py-1 text-muted">
          {job.source_name ?? job.source_type} · {postedLabel}
        </span>
      </div>

      {strengthChips.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {strengthChips.map((c) => (
            <span
              key={c}
              className="inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-2.5 py-1 text-xs font-semibold text-accent"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-accent" />
              {c}
            </span>
          ))}
        </div>
      ) : null}

      {job.reasoning ? <p className="text-sm text-muted">{job.reasoning}</p> : null}

      {dealbreakers.length > 0 ? (
        <Alert tone="error">
          Flags your deal-breakers: {dealbreakers.join(', ').replace(/_/g, ' ')}
        </Alert>
      ) : null}

      {detailLoading ? (
        <div className="border-t border-border pt-3">
          <h4 className="mb-2.5 text-sm font-bold">Why this matched</h4>
          <div className="space-y-2.5" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <div key={i}>
                <div className="mb-1 h-3 w-1/3 animate-pulse rounded bg-border/60" />
                <div className="h-2 w-full animate-pulse rounded-full bg-border/60" />
              </div>
            ))}
          </div>
        </div>
      ) : explanations.length > 0 ? (
        <div className="border-t border-border pt-3">
          <h4 className="mb-2.5 text-sm font-bold">Why this matched</h4>
          <div className="space-y-2.5">
            {explanations.slice(0, 6).map((e) => {
              const v = Math.round(Math.max(0, Math.min(1, e.value)) * 100);
              const barColor = v >= 75 ? 'bg-accent' : v >= 50 ? 'bg-warning' : 'bg-muted';
              return (
                <div key={e.feature}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-foreground/80">{e.note.split(':')[0].trim()}</span>
                    <span className="font-bold tabular-nums">{v}</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-border/60">
                    <div className={cx('h-full rounded-full', barColor)} style={{ width: `${v}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <JobFacts facts={detail?.facts ?? null} />

      <JobDescription
        sections={sections}
        raw={detail?.raw ?? null}
        loading={detailLoading}
        reformatting={sectionsPending}
      />

      {showApplyPrompt ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-accent/40 bg-accent/10 p-3 text-sm">
          <span>Did you apply to this job?</span>
          <div className="ml-auto flex gap-2">
            <Button size="sm" disabled={isPending} onClick={confirmApplied}>
              {isPending && lastAction === 'applied' ? 'Recording…' : 'Yes, I applied'}
            </Button>
            <Button size="sm" variant="secondary" disabled={isPending} onClick={dismissApplyPrompt}>
              Not yet
            </Button>
          </div>
        </div>
      ) : null}

      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
        <Button
          size="sm"
          variant="secondary"
          disabled={isPending}
          onClick={() => act('approve')}
        >
          {isPending && lastAction === 'approve' ? 'Approving…' : 'Approve'}
        </Button>
        <Button size="sm" variant="secondary" disabled={isPending} onClick={() => act('save')}>
          {isPending && lastAction === 'save' ? 'Saving…' : 'Save'}
        </Button>
        <Button size="sm" variant="danger" disabled={isPending} onClick={() => act('deny')}>
          {isPending && lastAction === 'deny' ? 'Denying…' : 'Deny'}
        </Button>
        {job.status === 'applied' ? (
          <Button size="sm" variant="secondary" disabled={isPending} onClick={() => act('approve')}>
            {isPending && lastAction === 'approve' ? 'Removing…' : 'Remove from Applied'}
          </Button>
        ) : null}
        <a
          href={job.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onApplyClick}
          className={cx(
            'inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-accent-fg transition hover:brightness-105',
            '[background-image:linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] shadow-[0_1px_2px_rgba(42,35,32,0.15)]',
            isPending && 'pointer-events-none opacity-50',
          )}
        >
          {isPending && lastAction === 'applied' ? 'Recording…' : 'Apply ↗'}
        </a>

        <button
          type="button"
          onClick={() => setDetailsOpen((v) => !v)}
          className="ml-auto text-xs font-medium text-muted hover:text-foreground hover:underline"
        >
          {detailsOpen ? 'Hide notes & tags' : 'Add notes / tags'}
        </button>
      </div>

      {detailsOpen ? (
        <div className="space-y-2 rounded-lg border border-border bg-background p-3">
          <div className="flex flex-wrap gap-1.5">
            {REASON_TAGS.map((tag) => (
              <button
                key={tag.key}
                type="button"
                onClick={() => toggleTag(tag.key)}
                className={cx(
                  'rounded-full border px-2.5 py-1 text-xs font-medium transition',
                  selectedTags.includes(tag.key)
                    ? 'border-accent bg-accent/15 text-accent'
                    : 'border-border text-muted hover:text-foreground',
                )}
              >
                {tag.label}
              </button>
            ))}
          </div>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Optional notes — applied on the next action you take."
            rows={2}
            className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent focus:ring-1 focus:ring-accent"
          />
          <p className="text-xs text-muted">
            Tags and notes attach to whichever action button you click next.
          </p>
        </div>
      ) : null}
    </Card>
  );
}

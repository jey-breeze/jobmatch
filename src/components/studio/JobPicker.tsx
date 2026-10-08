'use client';

import Link from 'next/link';
import { useState } from 'react';
import { cx } from '@/components/ui';
import type { StudioPickerJob } from '@/lib/types';
import { matchesSearch } from '@/lib/studio/picker-order';

/**
 * The job picker at the top of a Studio tool: the user's jobs as pills, title
 * over company, one of them chosen. Each pill is a link, so the chosen job
 * lives in the URL like it always has (`?job_id=`), and the tool below renders
 * for it on the server.
 */

/** Pills shown before "Show more". */
const FIRST_PILLS = 6;
/** A search box appears once the list is longer than this. */
const SEARCH_FROM = 6;

/** A pill that isn't a job (the coach's General practice), always shown first. */
export interface LeadingPill {
  title: string;
  subtitle: string;
  href: string;
  selected: boolean;
}

export function JobPicker({
  heading,
  jobs,
  selectedJobId,
  selectedApplicationId = null,
  basePath,
  emptyText,
  leading = null,
}: {
  heading: string;
  jobs: StudioPickerJob[];
  selectedJobId: string | null;
  selectedApplicationId?: string | null;
  basePath: string;
  emptyText: string;
  leading?: LeadingPill | null;
}) {
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(false);

  const isSelected = (job: StudioPickerJob) =>
    !leading?.selected &&
    job.jobId === selectedJobId && (selectedApplicationId === null || job.applicationId === selectedApplicationId);

  const matching = jobs.filter((job) => matchesSearch(job, search));
  // Searching shows every match; otherwise the first few, plus the chosen one
  // if it sits further down.
  const shown =
    search.trim() || expanded
      ? matching
      : matching.filter((job, i) => i < FIRST_PILLS || isSelected(job));
  const hidden = matching.length - shown.length;

  const hrefFor = (job: StudioPickerJob) => {
    const params = new URLSearchParams({ job_id: job.jobId });
    if (job.applicationId) params.set('application_id', job.applicationId);
    return `${basePath}?${params.toString()}`;
  };

  return (
    <section aria-labelledby="job-picker-heading" className="rounded-2xl border border-border bg-surface p-4">
      <h2 id="job-picker-heading" className="m-0 text-[15px] font-semibold text-foreground">
        {heading}
      </h2>

      {jobs.length > SEARCH_FROM ? (
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by title or company"
          aria-label="Search your jobs"
          className="mt-3 h-9 w-full rounded-lg border border-border-strong bg-surface px-3 text-sm text-foreground placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        />
      ) : null}

      {leading || shown.length > 0 ? (
        <ul className="m-0 mt-3 flex list-none flex-wrap gap-2 p-0">
          {leading ? (
            <li className="min-w-0 max-w-full">
              <Pill title={leading.title} subtitle={leading.subtitle} href={leading.href} selected={leading.selected} />
            </li>
          ) : null}
          {shown.map((job) => (
            <li key={`${job.jobId}:${job.applicationId ?? ''}`} className="min-w-0 max-w-full">
              <Pill title={job.title} subtitle={job.company} href={hrefFor(job)} selected={isSelected(job)} />
            </li>
          ))}
          {hidden > 0 ? (
            <li className="flex items-center">
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="rounded-md px-2 py-1 text-[13px] font-semibold text-accent-dark hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
              >
                Show {hidden} more
              </button>
            </li>
          ) : null}
        </ul>
      ) : null}

      {jobs.length === 0 ? (
        <p className="mb-0 mt-3 text-sm text-muted">{emptyText}</p>
      ) : shown.length === 0 ? (
        <p className="mb-0 mt-3 text-sm text-muted">No jobs match “{search.trim()}”.</p>
      ) : null}
    </section>
  );
}

function Pill({ title, subtitle, href, selected }: { title: string; subtitle: string; href: string; selected: boolean }) {
  return (
    <Link
      href={href}
      aria-current={selected ? 'page' : undefined}
      className={cx(
        'flex max-w-[15rem] flex-col rounded-xl border px-3 py-2 transition-colors duration-120 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground',
        selected ? 'border-accent bg-accent-soft' : 'border-border bg-surface hover:border-border-strong hover:bg-background',
      )}
    >
      <span className="truncate text-[13px] font-semibold text-foreground">{title}</span>
      <span className="truncate text-[12px] text-muted">{subtitle}</span>
    </Link>
  );
}

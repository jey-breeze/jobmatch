'use client';

import { useState } from 'react';
import { cx } from '@/components/ui';
import type { DescriptionSection } from '@/lib/types';

/**
 * "The role" section of the detail pane. The parent JobCard fetches the job's
 * detail once on open (getJobDetail) and passes the result here: LLM-reformatted
 * `sections` (cached per job) when available, otherwise the `raw` description
 * (clamped + expandable). A skeleton shows while the parent's fetch is in flight.
 */
export function JobDescription({
  sections,
  raw,
  loading,
  reformatting,
}: {
  sections: DescriptionSection[] | null;
  raw: string | null;
  loading: boolean;
  /** Sections are being generated; the raw text is showing meanwhile. */
  reformatting?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);

  // Nothing to show once loaded and there's no content either way.
  if (!loading && !sections && !raw) return null;

  return (
    <div className="border-t border-border pt-3">
      <div className="mb-2 flex items-baseline gap-2">
        <h4 className="text-sm font-bold">The role</h4>
        {reformatting ? (
          <span className="text-xs text-muted">tidying this up…</span>
        ) : null}
      </div>

      {loading ? (
        <div className="space-y-2" aria-hidden="true">
          <div className="h-3 w-2/3 animate-pulse rounded bg-border/60" />
          <div className="h-3 w-full animate-pulse rounded bg-border/60" />
          <div className="h-3 w-full animate-pulse rounded bg-border/60" />
          <div className="h-3 w-5/6 animate-pulse rounded bg-border/60" />
        </div>
      ) : sections ? (
        <div className="space-y-3">
          {sections.map((section, i) => (
            <div key={i}>
              <h5 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">
                {section.heading}
              </h5>
              {section.paragraphs.map((p, j) => (
                <p key={j} className="mb-1 text-sm leading-relaxed text-foreground/80">
                  {p}
                </p>
              ))}
              {section.bullets.length > 0 ? (
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-relaxed text-foreground/80">
                  {section.bullets.map((b, j) => (
                    <li key={j}>{b}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ))}
        </div>
      ) : raw ? (
        <div>
          <p
            className={cx(
              'whitespace-pre-line text-sm leading-relaxed text-foreground/80',
              !expanded && 'line-clamp-6',
            )}
          >
            {raw}
          </p>
          {raw.length > 400 ? (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="mt-1 text-xs font-medium text-accent hover:underline"
            >
              {expanded ? 'Show less' : 'Show more'}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

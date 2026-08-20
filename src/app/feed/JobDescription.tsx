'use client';

import { useEffect, useState } from 'react';
import { cx } from '@/components/ui';
import type { DescriptionSection } from '@/lib/types';
import { getFormattedDescription } from './actions';

/**
 * "The role" section of the detail pane. On open it fetches the LLM-reformatted
 * sections (cached per job, computed lazily the first time any user opens it);
 * a skeleton shows while it loads. Falls back to the raw description (clamped +
 * expandable) when the LLM is off or the reform fails.
 *
 * Reset per job by keying the parent JobCard on job_id, so this remounts with
 * fresh state when the selected job changes.
 */
export function JobDescription({ jobId, raw }: { jobId: string; raw: string | null }) {
  const [sections, setSections] = useState<DescriptionSection[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let active = true;
    getFormattedDescription(jobId).then((res) => {
      if (active) {
        setSections(res);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [jobId]);

  if (!raw) return null;

  return (
    <div className="border-t border-border pt-3">
      <h4 className="mb-2 text-sm font-bold">The role</h4>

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
      ) : (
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
      )}
    </div>
  );
}

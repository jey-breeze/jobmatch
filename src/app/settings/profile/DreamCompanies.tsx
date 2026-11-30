'use client';

import { useEffect, useId, useRef, useState, useTransition } from 'react';
import { Alert, Button, Input, cx } from '@/components/ui';
import { DREAM_COMPANY_CAP, type CompanyHit, type DreamCompany } from '@/lib/types';
import { addDreamCompany, removeDreamCompany, requestDreamCompany, searchCompanies } from './actions';

/** Wait this long after the last keystroke before searching. */
const SEARCH_DELAY_MS = 250;

function openRoles(n: number): string {
  return n === 1 ? '1 open role' : `${n} open roles`;
}

/**
 * Settings → Profile → Dream companies: up to ten companies someone really
 * wants to work for (docs/DREAM-COMPANIES-PLAN.md). Search Weavio's companies
 * and add one, ask for one Weavio doesn't track yet, or remove one.
 */
export function DreamCompanies({ list }: { list: DreamCompany[] }) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<CompanyHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, startBusy] = useTransition();
  const latest = useRef('');
  const resultsId = useId();

  const full = list.length >= DREAM_COMPANY_CAP;
  const onList = new Set(list.flatMap((d) => (d.companyId ? [d.companyId] : [])));
  const q = query.trim();

  useEffect(() => {
    latest.current = q;
    if (q.length < 2) return;
    const timer = setTimeout(() => {
      setSearching(true);
      void searchCompanies(q).then((res) => {
        // A slower answer to an older query must not replace a newer one.
        if (latest.current !== q) return;
        setSearching(false);
        if (res.ok) setHits(res.hits);
        else setError(res.error);
      });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [q]);

  function run(action: () => Promise<{ ok: true } | { ok: false; error: string }>, clear = true) {
    setError(null);
    startBusy(async () => {
      const res = await action();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      if (clear) {
        setQuery('');
        setHits(null);
      }
    });
  }

  const shownHits = q.length >= 2 ? hits : null;

  return (
    <div className="space-y-3 rounded-[11px] border border-border bg-surface px-[15px] py-[13px]">
      <div className="flex items-baseline justify-between gap-3">
        <p className="m-0 text-[12.5px] text-muted [text-wrap:pretty]">
          The companies you&rsquo;d most like to work for. When their jobs fit you, they go to the top of
          your feed, and Home points out new ones.
        </p>
        <span className="shrink-0 text-[12px] font-semibold tabular-nums text-muted">
          {list.length} of {DREAM_COMPANY_CAP}
        </span>
      </div>

      {list.length > 0 ? (
        <ul className="m-0 list-none divide-y divide-border p-0">
          {list.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="m-0 truncate text-sm font-semibold">
                  <span aria-hidden="true" className="mr-1 text-accent">
                    ★
                  </span>
                  {d.name}
                </p>
                <p className="m-0 text-xs text-muted">
                  {d.requestedName
                    ? 'Waiting to be added. Weavio doesn’t track this company yet.'
                    : [openRoles(d.openJobs), d.hasBoard ? 'checked twice a day' : null].filter(Boolean).join(' · ')}
                </p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => run(() => removeDreamCompany({ id: d.id }), false)}
                aria-label={`Remove ${d.name} from dream companies`}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      {error ? <Alert tone="error">{error}</Alert> : null}

      {full ? (
        <p className="m-0 text-[12.5px] text-muted">
          That&rsquo;s all {DREAM_COMPANY_CAP}. Remove one to add another.
        </p>
      ) : (
        <div>
          <label htmlFor="dream-search" className="mb-1.5 block text-sm font-medium">
            Add a company
          </label>
          <Input
            id="dream-search"
            type="search"
            autoComplete="off"
            placeholder="Search companies, e.g. Stripe"
            value={query}
            maxLength={80}
            aria-controls={resultsId}
            onChange={(e) => {
              setQuery(e.target.value);
              setHits(null);
              setError(null);
            }}
          />
          <div id={resultsId} aria-live="polite" className="mt-1.5">
            {shownHits === null ? (
              searching && q.length >= 2 ? <p className="m-0 text-xs text-muted">Searching…</p> : null
            ) : shownHits.length > 0 ? (
              <ul className="m-0 list-none rounded-xl border border-border p-1">
                {shownHits.map((hit) => {
                  const added = onList.has(hit.id);
                  return (
                    <li key={hit.id}>
                      <button
                        type="button"
                        disabled={busy || added}
                        onClick={() => run(() => addDreamCompany(hit.id))}
                        className={cx(
                          'flex w-full items-baseline justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-sm',
                          'hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:opacity-60',
                        )}
                      >
                        <span className="truncate font-semibold">{hit.name}</span>
                        <span className="shrink-0 text-xs text-muted">
                          {added ? 'On your list' : openRoles(hit.openJobs)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {shownHits !== null && !searching ? (
              <p className="m-0 mt-1.5 text-xs text-muted">
                {shownHits.length === 0 ? <>Weavio doesn&rsquo;t track &ldquo;{q}&rdquo; yet. </> : <>Not listed? </>}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => requestDreamCompany(q))}
                  className="rounded-[3px] font-semibold text-accent-dark underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                >
                  Ask us to add &ldquo;{q}&rdquo;
                </button>
              </p>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

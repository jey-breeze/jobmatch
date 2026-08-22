import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { mergeSignal, readOverrides } from '@/lib/resume/signal-merge';
import type { ResumeSignal } from '@/lib/types';
import { ADAPTERS } from '@/lib/ingestion/registry';
import { parseCountry } from './country';
import { FeedFilters, type CountryOption, type SourceOption } from './FeedFilters';
import { FeedTabs } from './FeedTabs';
import { groupFeedItems } from './group';
import { FeedSplit } from './FeedSplit';
import { WarmPostings } from './WarmPostings';
import { TrackView } from '@/lib/analytics/TrackView';
import { mapFeedRow, type FeedListRow } from './map-row';
import { Pagination } from './Pagination';
import { activeFilterNames, feedHref, parseFeedQuery, type FeedQuery } from './query';
import { RefreshFeedButton } from './RefreshFeedButton';

/** Grouped job cards per feed page. */
/**
 * Twelve, matching Home's "Today's queue · 12". They were 25 and 12, so the
 * queue promised one number and the feed showed another. Twelve is also the
 * batch whose descriptions get read on arrival — see WarmPostings.
 */
const PAGE_SIZE = 12;

export default async function FeedPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // The auth + onboarding gate now lives in AppShell (feed/layout.tsx). This
  // null check remains only to narrow `user` for the query below — AppShell has
  // already redirected an unauthenticated visitor before this page renders.
  if (!user) {
    redirect('/login');
  }

  const sp = await searchParams;
  const query = parseFeedQuery(sp);
  // `?job=<id>` opens that role's detail pane on arrival — Home's queue
  // preview links straight to a role rather than dropping the reader on the
  // list to find it again.
  const jobParam = Array.isArray(sp.job) ? sp.job[0] : sp.job;
  const openJobId = typeof jobParam === 'string' && jobParam.length > 0 ? jobParam : null;

  // The active résumé, for the decision card's requirements checklist. Two
  // small columns off one row — the card compares the posting's stated asks
  // against these rather than re-deriving them per job.
  const [{ data: resume }, { data: profileRow }] = await Promise.all([
    supabase
      .from('resumes')
      .select('parsed, raw_text')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .eq('parse_status', 'parsed')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from('profiles').select('resume_overrides').eq('id', user.id).maybeSingle(),
  ]);

  // Corrections from Settings win over the parse. Without this the card would
  // keep telling someone a requirement is unmet after they fixed the field
  // that answers it — the worst possible response to being corrected.
  const signal = mergeSignal(
    resume?.parsed && typeof resume.parsed === 'object'
      ? (resume.parsed as Partial<ResumeSignal>)
      : null,
    readOverrides(profileRow?.resume_overrides),
  );
  const candidate = {
    yearsExperience: signal.years_experience,
    educationLevel: signal.education_level,
    experienceAreas: signal.experience_areas,
    // Searched for tool and domain mentions the 15-skill parse dropped.
    resumeText: resume?.raw_text ?? null,
  };

  // Deliberately exclude the two heavy columns — `description` (~6.6 MB across a
  // full feed) and `signals` (~1.7 MB) — from the list query. The list rows and
  // grouping never use them; only the one open job's detail pane does, and it
  // fetches them lazily on select (getJobDetail). Selecting `*` here shipped
  // ~8.6 MB per navigation and made every tab/filter change take seconds.
  const { data: feedRows, error: feedError } = await supabase
    .from('job_feed')
    .select(
      'job_id, title, company, location, remote_mode, salary_min, salary_max, salary_currency, salary_period, url, source_type, source_name, posted_at, first_seen_at, score, reasoning, scored_by, scored_at, status',
    )
    .eq('user_id', user.id)
    // Best match first; among similar scores, the fresher listing wins. Age is
    // shown on each card but never overrides score — a strong old-but-still-open
    // match should still outrank a weak fresh one.
    .order('score', { ascending: false })
    .order('posted_at', { ascending: false, nullsFirst: false });

  if (feedError) {
    return (
      <Alert tone="error">Failed to load your feed: {feedError.message}</Alert>
    );
  }

  const allItems = ((feedRows ?? []) as FeedListRow[])
    .map(mapFeedRow)
    .filter((item) => item !== null);

  const counts: Record<string, number> = {};
  for (const item of allItems) {
    counts[item.status] = (counts[item.status] ?? 0) + 1;
  }

  const statusItems = allItems.filter((item) => item.status === query.tab);

  const searchLower = query.q.toLowerCase();
  const filteredItems = statusItems.filter((item) => {
    if (query.minScore > 0 && item.score < query.minScore) return false;
    if (query.remote && item.remote_mode !== query.remote) return false;
    if (query.source && item.source_type !== query.source) return false;
    if (query.country && parseCountry(item.location) !== query.country) return false;
    if (
      searchLower &&
      !item.title.toLowerCase().includes(searchLower) &&
      !item.company.toLowerCase().includes(searchLower)
    ) {
      return false;
    }
    return true;
  });

  // Collapse same-role-different-city duplicates AFTER filtering, so a search or
  // filter still reaches every individual listing.
  const groups = groupFeedItems(filteredItems);

  // Paginate the grouped cards. Clamp the requested page so a stale/too-high
  // ?page= (e.g. after switching to a smaller tab) lands on the last real page.
  const totalPages = Math.max(1, Math.ceil(groups.length / PAGE_SIZE));
  const page = Math.min(query.page, totalPages);
  const pageGroups = groups.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const sourceOptions: SourceOption[] = [
    ...new Set(allItems.map((item) => item.source_type)),
  ]
    .sort()
    .map((type) => ({ value: type, label: ADAPTERS[type]?.label ?? type }));

  const countryOptions: CountryOption[] = [
    ...new Set(
      allItems.map((item) => parseCountry(item.location)).filter((c): c is string => c !== null),
    ),
  ]
    .sort()
    .map((value) => ({ value }));

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Job feed</h1>
        <RefreshFeedButton />
      </div>

      <FeedTabs query={query} counts={counts} />

      <div className="mt-4">
        <FeedFilters query={query} sourceOptions={sourceOptions} countryOptions={countryOptions} />
      </div>

      {allItems.length === 0 ? (
        <NoJobsIngestedYet />
      ) : statusItems.length === 0 ? (
        <EmptyTabState tab={query.tab} />
      ) : filteredItems.length === 0 ? (
        <NoFilterMatches query={query} />
      ) : (
        <>
          <>
          <TrackView
            // Keyed so a tab, filter or page change records a new view; React
            // would otherwise keep one mount alive across all of them.
            key={`${query.tab}:${page}:${filteredItems.length}`}
            event="feed_viewed"
            props={{
              tab: query.tab,
              page,
              result_count: filteredItems.length,
              filters_active: activeFilterNames(query),
            }}
          />
          <WarmPostings jobIds={pageGroups.map((g) => g.job_id)} />
          <FeedSplit groups={pageGroups} candidate={candidate} initialJobId={openJobId} />
        </>
          <Pagination query={{ ...query, page }} totalPages={totalPages} />
        </>
      )}
    </div>
  );
}

function NoJobsIngestedYet() {
  return (
    <div className="rounded-xl border border-dashed border-border p-8 text-center">
      <h2 className="text-sm font-semibold">No jobs in your feed yet</h2>
      <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
        New listings are pulled in automatically on a schedule. Hit{' '}
        <span className="font-medium text-foreground">Refresh feed</span> above to score any that
        have already been ingested.
      </p>
    </div>
  );
}

const TAB_EMPTY_LABEL: Record<string, string> = {
  pending: 'No pending jobs right now — check back after your next ingestion run.',
  approve: "You haven't approved any jobs yet.",
  save: "You haven't saved any jobs yet.",
  applied: "You haven't applied to any jobs yet.",
  deny: "You haven't denied any jobs yet.",
};

function EmptyTabState({ tab }: { tab: string }) {
  return (
    <div className="rounded-xl border border-dashed border-border p-8 text-center">
      <p className="text-sm text-muted">{TAB_EMPTY_LABEL[tab] ?? 'Nothing here yet.'}</p>
    </div>
  );
}

function NoFilterMatches({ query }: { query: FeedQuery }) {
  return (
    <div className="rounded-xl border border-dashed border-border p-8 text-center">
      <p className="text-sm text-muted">No jobs match these filters.</p>
      <Link
        href={feedHref(query, { q: '', minScore: 0, remote: '', source: '', country: '' })}
        className="mt-1 inline-block text-sm font-medium text-accent hover:underline"
      >
        Clear filters
      </Link>
    </div>
  );
}

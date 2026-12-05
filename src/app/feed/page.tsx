import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Alert, cx, scoreBand } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { selectAll } from '@/lib/supabase/pages';
import { mergeSignal, readOverrides } from '@/lib/resume/signal-merge';
import type { FeedItem, ResumeSignal } from '@/lib/types';
import { parseCountry } from './country';
import { FeedToolbar } from './FeedToolbar';
import { FeedCountLine } from './FeedCountLine';
import { FeedPlaceLine } from './FeedPlaceLine';
import { hiddenByPlace, jobPlaceFit, placePrefs } from '@/lib/location/feed-places';
import { FeedFilterBar } from './FeedFilterBar';
import { applyFilters, facetCounts, filterPatch, removableFilters } from './filters';
import { FeedTabs } from './FeedTabs';
import { groupFeedItems } from './group';
import { linkedPage } from './linked';
import { FeedSplit } from './FeedSplit';
import { WarmPostings } from './WarmPostings';
import { TrackView } from '@/lib/analytics/TrackView';
import { mapFeedRow, type FeedListRow } from './map-row';
import { Pagination } from './Pagination';
import { activeFilterNames, FEED_TABS, feedHref, parseFeedQuery, statusesForTab, type FeedQuery } from './query';
import { getLocalToday } from '@/lib/timezone';
import { pageTimer } from '@/lib/timing';
import { formatAgeShort, formatSalary, isNewToday } from './format';
import { RefreshFeedButton } from './RefreshFeedButton';
import { AddJobButton } from '@/components/AddJobButton';
import { AddResumeCard } from '@/components/AddResumeCard';
import { dreamCompanyIds, loadDreamCompanies } from '@/lib/dream-companies-db';
import { dreamFirst, isDreamJob } from '@/lib/dream-companies';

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
  const timer = pageTimer('feed');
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
  timer.step('auth');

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
  const [{ data: resume }, { data: profileRow }, { data: applicationRow }, dreamLoad] = await Promise.all([
    supabase
      .from('resumes')
      .select('parsed, raw_text')
      .eq('user_id', user.id)
      .eq('is_active', true)
      .eq('parse_status', 'parsed')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from('profiles').select('resume_overrides, locations, remote_modes').eq('id', user.id).maybeSingle(),
    // "Will you need visa sponsorship?" from Settings → Applications, for the
    // card's sponsorship row. One boolean, scoped to this user.
    supabase.from('application_profiles').select('needs_sponsorship').eq('user_id', user.id).maybeSingle(),
    // Dream companies rank first and get a star. A failure here says so and
    // leaves the feed in plain score order rather than failing the page.
    loadDreamCompanies(supabase).then(
      (list) => ({ ids: dreamCompanyIds(list), error: null }),
      (e: unknown) => ({ ids: new Set<string>(), error: e instanceof Error ? e.message : String(e) }),
    ),
  ]);
  timer.step('resume');
  const dreamIds = dreamLoad.ids;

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
    needsSponsorship: applicationRow?.needs_sponsorship ?? null,
  };

  // Deliberately exclude the two heavy columns — `description` (~6.6 MB across a
  // full feed) and `signals` (~1.7 MB) — from the list query. The list rows and
  // grouping never use them; only the one open job's detail pane does, and it
  // fetches them lazily on select (getJobDetail). Selecting `*` here shipped
  // ~8.6 MB per navigation and made every tab/filter change take seconds.
  //
  // Every page of it: PostgREST stops at 1,000 rows without saying so, and the
  // rows past that are the lowest scores, so a feed of 1,041 quietly lost its
  // last 41, and a link to one of them (the extension's Open in Weavio) opened
  // nothing. job_id ends the order so rows can't shift between pages.
  const { data: feedRows, error: feedError } = await selectAll((from, to) =>
    supabase
      .from('job_feed')
      .select(
        'job_id, title, company, location, remote_mode, salary_min, salary_max, salary_currency, salary_period, url, source_type, source_name, posted_at, first_seen_at, score, reasoning, scored_by, scored_at, status, company_id',
      )
      .eq('user_id', user.id)
      // Best match first; among similar scores, the fresher listing wins. Age is
      // shown on each card but never overrides score — a strong old-but-still-open
      // match should still outrank a weak fresh one.
      .order('score', { ascending: false })
      .order('posted_at', { ascending: false, nullsFirst: false })
      .order('job_id', { ascending: true })
      .range(from, to),
  );
  timer.step('roles');

  if (feedError) {
    return (
      <Alert tone="error">Failed to load your feed: {feedError.message}</Alert>
    );
  }

  // Where each job stands against the places they chose, read the same way
  // the score's location factor reads it. The inbox hides jobs somewhere
  // else unless they switch to every location (?where=all).
  const prefs = placePrefs(profileRow?.locations, profileRow?.remote_modes, signal.location);
  const showAllPlaces = query.where === 'all';
  const everyItem = ((feedRows ?? []) as FeedListRow[])
    .map(mapFeedRow)
    .filter((item) => item !== null)
    .map((item) => ({ ...item, place_fit: jobPlaceFit(item, prefs) }));
  // A link to one job (Home's queue, the extension's Open in Weavio) still
  // opens it, wherever it is.
  const allItems = everyItem.filter(
    (item) => item.job_id === openJobId || !hiddenByPlace(item.status, item.place_fit, showAllPlaces),
  );
  const hiddenByPlaceCount = everyItem.filter((item) => hiddenByPlace(item.status, item.place_fit, false)).length;

  // Per-status tallies, folded into the four tab counts.
  const byStatus: Record<string, number> = {};
  for (const item of allItems) byStatus[item.status] = (byStatus[item.status] ?? 0) + 1;
  const tabCounts: Record<string, number> = {};
  for (const t of FEED_TABS) {
    tabCounts[t.key] = t.statuses.reduce((n, st) => n + (byStatus[st] ?? 0), 0);
  }

  const tabStatuses = statusesForTab(query.tab);
  const statusItems = allItems.filter((item) => tabStatuses.includes(item.status));

  // Legacy source/country params still apply if hand-typed; the pill filters
  // (posted/field/pay/remote/score) and search run through the shared applyFilters.
  const legacyFiltered = statusItems.filter((item) => {
    if (query.source && item.source_type !== query.source) return false;
    if (query.country && parseCountry(item.location) !== query.country) return false;
    return true;
  });
  const pillFiltered = applyFilters(legacyFiltered, query);
  const dreamCount = pillFiltered.filter((item) => isDreamJob(item, dreamIds)).length;
  const filteredItems = query.dream ? pillFiltered.filter((item) => isDreamJob(item, dreamIds)) : pillFiltered;
  const counts = facetCounts(legacyFiltered, query);

  // Sort before grouping so the representative of each group is chosen from the
  // sorted order. Best match is the default; Newest and Pay are explicit picks.
  const sorted = [...filteredItems].sort((a, b) => {
    if (query.sort === 'newest') {
      return (b.posted_at ?? '').localeCompare(a.posted_at ?? '');
    }
    if (query.sort === 'pay') {
      const pay = (i: typeof a) => i.salary_max ?? i.salary_min ?? -1;
      return pay(b) - pay(a);
    }
    return b.score - a.score || (b.posted_at ?? '').localeCompare(a.posted_at ?? '');
  });
  // Best match puts dream companies that fit first; their scores don't change.
  const ranked = query.sort === 'match' ? dreamFirst(sorted, dreamIds) : sorted;

  // Collapse same-role-different-city duplicates AFTER sorting/filtering, so a
  // search or filter still reaches every individual listing.
  const groups = groupFeedItems(ranked);

  const today = await getLocalToday();
  const newToday = allItems.filter((i) => isNewToday(i.first_seen_at, today)).length;
  const filtersActive = activeFilterNames(query).length > 0;

  // Paginate the grouped cards. Clamp the requested page so a stale/too-high
  // ?page= (e.g. after switching to a smaller tab) lands on the last real page.
  const totalPages = Math.max(1, Math.ceil(groups.length / PAGE_SIZE));
  // A `?job=` link without `?page=` opens on the page holding that role.
  const { page, openId: openGroupId } = linkedPage(groups, openJobId, query.page, sp.page !== undefined, PAGE_SIZE);
  const pageGroups = groups.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  timer.step('build');
  timer.done({ rows: allItems.length, groups: groups.length });

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="m-0 text-[22px] font-[650] tracking-[-0.01em]">Feed</h1>
          <span className="text-[12.5px] text-muted">
            {newToday > 0 ? `${newToday} new today` : 'No new roles today'}
          </span>
        </div>
        <div className="flex items-start gap-2">
          <AddJobButton defaultStage={query.tab === 'applied' ? 'applied' : 'saved'} />
          <RefreshFeedButton />
        </div>
      </div>

      {resume ? null : <AddResumeCard variant="line" className="mb-3" />}

      <FeedTabs query={query} counts={tabCounts} />

      <FeedToolbar query={query} />

      {dreamLoad.error ? (
        <div className="mb-3">
          <Alert tone="error">{dreamLoad.error}</Alert>
        </div>
      ) : null}

      {statusItems.length > 0 ? <FeedFilterBar query={query} counts={counts} dreamCount={dreamCount} /> : null}

      {statusItems.length > 0 ? (
        <FeedCountLine
          total={statusItems.length}
          shown={filteredItems.length}
          filtersActive={filtersActive}
          sort={query.sort}
        />
      ) : null}

      {query.tab === 'inbox' ? (
        <FeedPlaceLine
          query={query}
          places={prefs.locations}
          remote={prefs.remoteModes.length === 0 || prefs.remoteModes.includes('remote')}
          hidden={hiddenByPlaceCount}
        />
      ) : null}

      {everyItem.length === 0 ? (
        <NoJobsIngestedYet />
      ) : statusItems.length === 0 ? (
        <EmptyTabState tab={query.tab} />
      ) : filteredItems.length === 0 ? (
        <NoFilterMatches query={query} baseItems={legacyFiltered} today={today} />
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
          <FeedSplit
            groups={pageGroups}
            candidate={candidate}
            initialJobId={openGroupId}
            today={today}
            selectable={query.tab === 'inbox' || query.tab === 'saved'}
            dreamCompanyIds={[...dreamIds]}
          />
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
  inbox: 'Your inbox is clear — check back after the next ingestion run.',
  saved: "You haven't saved any roles yet.",
  applied: "You haven't applied to any roles yet.",
  denied: "You haven't denied any roles yet.",
};

function EmptyTabState({ tab }: { tab: string }) {
  return (
    <div className="rounded-xl border border-dashed border-border p-8 text-center">
      <p className="text-sm text-muted">{TAB_EMPTY_LABEL[tab] ?? 'Nothing here yet.'}</p>
    </div>
  );
}

/**
 * Zero results with a way forward, not a dead end. Names which single filter is
 * doing the excluding and how many roles removing it brings back, then shows a
 * few near-misses — rows that fail exactly one filter — dimmed, so the user can
 * see what they're trading away.
 */
function NoFilterMatches({
  query,
  baseItems,
  today,
}: {
  query: FeedQuery;
  baseItems: FeedItem[];
  today: string;
}) {
  const removals = removableFilters(baseItems, query);

  // The top removable filter's near-misses: since the full filter yields zero,
  // every row that passes all filters EXCEPT that one fails only that one.
  const topRemoval = removals.find((r) => r.restored > 0) ?? null;
  const missedFilterLabel = topRemoval?.label ?? '';
  const nearMisses = topRemoval ? applyFilters(baseItems, query, topRemoval.key).slice(0, 3) : [];

  return (
    <div className="mt-3">
      <div className="rounded-[12px] border border-dashed border-border-strong bg-surface p-6 text-center">
        <p className="m-0 text-[14px] font-bold">Nothing matches that combination.</p>
        <p className="mx-auto mt-1 mb-3 max-w-md text-[12.5px] text-muted">
          Your filters are narrower than the current results. Loosen one:
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          {removals.map((r) => (
            <Link
              key={r.key}
              href={feedHref(query, filterPatch(r.key, ''))}
              className="rounded-full border border-border-strong bg-background px-3.5 py-1.5 text-[12.5px] font-semibold transition hover:border-accent"
            >
              Remove {r.label} → {r.restored} {r.restored === 1 ? 'role' : 'roles'}
            </Link>
          ))}
        </div>
      </div>

      {nearMisses.length > 0 ? (
        <div className="mt-4">
          <p className="m-0 mb-2 text-[12px] text-muted">
            These {nearMisses.length} near-{nearMisses.length === 1 ? 'miss' : 'misses'} only fail your{' '}
            {missedFilterLabel} filter:
          </p>
          <div className="flex flex-col gap-2 opacity-[.62]">
            {groupFeedItems(nearMisses).map((g) => (
              <NearMissRow key={g.job_id} group={g} today={today} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** A static, non-interactive preview row for the near-miss list. */
function NearMissRow({ group, today }: { group: ReturnType<typeof groupFeedItems>[number]; today: string }) {
  const band = scoreBand(group.score);
  const salary = formatSalary(group.salary_min, group.salary_max, group.salary_currency, group.salary_period);
  const pay = salary === 'Not listed' ? 'No pay posted' : salary;
  const isNew = isNewToday(group.first_seen_at, today);
  return (
    <div className="flex items-center gap-3 rounded-[12px] border border-border bg-surface px-[15px] py-3">
      <span aria-hidden="true" className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full bg-accent-soft text-[14px] font-bold text-accent-dark">
        {group.company.charAt(0).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-semibold">{group.title}</span>
        <span className="block truncate text-[12px] text-muted">{group.company} · {pay}</span>
      </span>
      <span className="w-[86px] shrink-0 text-right">
        {isNew ? <span className="block text-[11px] font-bold uppercase tracking-wide text-accent-dark">New</span> : null}
        <span className="block text-[11.5px] tabular-nums text-muted">{formatAgeShort(group.posted_at)}</span>
      </span>
      <span className={cx('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold', band.className)}>{band.label}</span>
      <span className="w-[30px] shrink-0 text-right text-[17px] font-bold tabular-nums">{group.score}</span>
    </div>
  );
}

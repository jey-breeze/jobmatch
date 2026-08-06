import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { ADAPTERS } from '@/lib/ingestion/registry';
import { FeedFilters, type SourceOption } from './FeedFilters';
import { FeedTabs } from './FeedTabs';
import { groupFeedItems } from './group';
import { JobCard } from './JobCard';
import { mapFeedRow } from './map-row';
import { feedHref, parseFeedQuery, type FeedQuery } from './query';

export default async function FeedPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('onboarding_completed_at')
    .eq('id', user.id)
    .maybeSingle();

  if (!profile?.onboarding_completed_at) {
    redirect('/onboarding');
  }

  const query = parseFeedQuery(await searchParams);

  const [{ data: feedRows, error: feedError }, { data: sources }] = await Promise.all([
    supabase.from('job_feed').select('*').eq('user_id', user.id).order('score', { ascending: false }),
    supabase.from('job_sources').select('id, active').eq('user_id', user.id),
  ]);

  if (feedError) {
    return (
      <Alert tone="error">Failed to load your feed: {feedError.message}</Alert>
    );
  }

  const allItems = (feedRows ?? [])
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

  const sourceOptions: SourceOption[] = [
    ...new Set(allItems.map((item) => item.source_type)),
  ]
    .sort()
    .map((type) => ({ value: type, label: ADAPTERS[type]?.label ?? type }));

  const hasAnySources = (sources ?? []).length > 0;
  const hasActiveSources = (sources ?? []).some((s) => s.active);

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-xl font-semibold">Job feed</h1>
      </div>

      <FeedTabs query={query} counts={counts} />

      <div className="mt-4">
        <FeedFilters query={query} sourceOptions={sourceOptions} />
      </div>

      {allItems.length === 0 ? (
        <NoJobsIngestedYet hasAnySources={hasAnySources} hasActiveSources={hasActiveSources} />
      ) : statusItems.length === 0 ? (
        <EmptyTabState tab={query.tab} />
      ) : filteredItems.length === 0 ? (
        <NoFilterMatches query={query} />
      ) : (
        <div className="grid gap-3">
          {groups.map((group) => (
            <JobCard key={group.job_id} job={group} />
          ))}
        </div>
      )}
    </div>
  );
}

function NoJobsIngestedYet({
  hasAnySources,
  hasActiveSources,
}: {
  hasAnySources: boolean;
  hasActiveSources: boolean;
}) {
  return (
    <div className="rounded-xl border border-dashed border-border p-8 text-center">
      <h2 className="text-sm font-semibold">No jobs ingested yet</h2>
      <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
        {!hasAnySources
          ? "You don't have any job sources configured yet."
          : !hasActiveSources
            ? 'Your job sources are all disabled.'
            : "Your sources are set up, but haven't pulled in any listings yet."}{' '}
        Head to{' '}
        <Link href="/settings/sources" className="font-medium text-accent hover:underline">
          Settings &gt; Sources
        </Link>{' '}
        to configure sources and use the &ldquo;Run ingestion now&rdquo; button to fetch listings.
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
        href={feedHref(query, { q: '', minScore: 0, remote: '', source: '' })}
        className="mt-1 inline-block text-sm font-medium text-accent hover:underline"
      >
        Clear filters
      </Link>
    </div>
  );
}

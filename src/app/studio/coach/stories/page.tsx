import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { StoryList, type StoryItem } from './StoryList';

/**
 * The story bank: the answers worth keeping, saved across every job's practice
 * and fed back into the next session's rewrites. Newest first, editable inline,
 * deletable. A story carries a "From" link back to the job it was practiced for
 * when we still know it.
 */
export default async function StoryBankPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: rows } = await supabase
    .from('coach_stories')
    .select('id, title, body, competency, source_turn_id, updated_at')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });
  const stories = rows ?? [];

  // Resolve a "From" link for stories that recorded the turn they came from:
  // turn -> session -> job, then the coach page for that job.
  const fromByStory = new Map<string, { href: string; label: string }>();
  const turnIds = stories.flatMap((s) => (s.source_turn_id ? [s.source_turn_id] : []));
  if (turnIds.length > 0) {
    const { data: turnRows } = await supabase
      .from('coach_turns')
      .select('id, session_id')
      .eq('user_id', user.id)
      .in('id', turnIds);
    const sessionByTurn = new Map((turnRows ?? []).map((t) => [t.id, t.session_id]));

    const sessionIds = [...new Set([...sessionByTurn.values()])];
    const jobBySession = new Map<string, string>();
    if (sessionIds.length > 0) {
      const { data: sessionRows } = await supabase
        .from('coach_sessions')
        .select('id, job_id')
        .eq('user_id', user.id)
        .in('id', sessionIds);
      for (const s of sessionRows ?? []) if (s.job_id) jobBySession.set(s.id, s.job_id);
    }

    const jobIds = [...new Set([...jobBySession.values()])];
    const jobById = new Map<string, { title: string; company: string }>();
    if (jobIds.length > 0) {
      const { data: jobRows } = await supabase.from('jobs').select('id, title, company').in('id', jobIds);
      for (const j of jobRows ?? []) jobById.set(j.id, { title: j.title, company: j.company });
    }

    for (const s of stories) {
      if (!s.source_turn_id) continue;
      const sessionId = sessionByTurn.get(s.source_turn_id);
      const jobId = sessionId ? jobBySession.get(sessionId) : undefined;
      if (!jobId) continue;
      const job = jobById.get(jobId);
      fromByStory.set(s.id, {
        href: `/studio/coach?job_id=${jobId}`,
        label: job ? `From ${job.title} · ${job.company}` : 'From a past session',
      });
    }
  }

  const items: StoryItem[] = stories.map((s) => ({
    id: s.id,
    title: s.title,
    body: s.body,
    competency: s.competency,
    updatedAt: s.updated_at,
    from: fromByStory.get(s.id) ?? null,
  }));

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold leading-tight text-foreground">Story bank</h1>
        <p className="mt-1 text-sm text-muted">
          The answers worth keeping. Saved here from any practice session, and offered back as a
          starting point when a future question fits one.
        </p>
      </div>

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-8 text-center">
          <p className="text-sm font-medium text-foreground">No saved stories yet</p>
          <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">
            When you tell a specific story in a practice session, save it from your feedback and it
            will live here.
          </p>
          <Link
            href="/studio/coach"
            className="mt-4 inline-block rounded-md bg-accent px-4 py-2 text-sm font-semibold text-accent-fg hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            Go practice
          </Link>
        </div>
      ) : (
        <StoryList stories={items} />
      )}
    </div>
  );
}

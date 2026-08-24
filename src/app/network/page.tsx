import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { getLocalToday } from '@/lib/timezone';
import type { Contact, ContactInteraction } from '@/lib/types';
import { TrackView } from '@/lib/analytics/TrackView';
import { QuickAdd } from './QuickAdd';
import { NetworkView, type ContactWithLog } from './NetworkView';
import { NetworkEmpty } from './NetworkEmpty';

export default async function NetworkPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: rows, error } = await supabase
    .from('contacts')
    .select('id, name, company, role, email, linkedin, status, goal, follow_up_date, notes')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    return <Alert tone="error">Failed to load your contacts: {error.message}</Alert>;
  }

  const contacts: Contact[] = rows ?? [];
  const today = await getLocalToday();

  // One query for every interaction, grouped by contact, rather than a query
  // per row. Newest first so each timeline reads top-down and the head is the
  // last touch.
  const byContact = new Map<string, ContactInteraction[]>();
  if (contacts.length > 0) {
    const { data: interactions } = await supabase
      .from('contact_interactions')
      .select('id, contact_id, kind, occurred_on, note')
      .eq('user_id', user.id)
      .order('occurred_on', { ascending: false });
    for (const row of interactions ?? []) {
      const list = byContact.get(row.contact_id) ?? [];
      list.push(row);
      byContact.set(row.contact_id, list);
    }
  }

  const initial: ContactWithLog[] = contacts.map((contact) => ({
    contact,
    interactions: byContact.get(contact.id) ?? [],
  }));

  // For the header badge only; NetworkView owns the live grouping after mount.
  const dueCount = contacts.filter(
    (c) => c.follow_up_date !== null && c.follow_up_date <= today,
  ).length;

  return (
    <div className="mx-auto w-full max-w-[720px] pb-16">
      <TrackView event="network_viewed" props={{ contact_count: contacts.length }} />

      <div className="mb-0.5 flex flex-wrap items-center gap-2.5">
        <h1 className="m-0 text-[22px] font-bold tracking-[-0.015em]">Network</h1>
        <span className="text-[13.5px] text-muted">
          {contacts.length} {contacts.length === 1 ? 'person' : 'people'}
        </span>
        {dueCount > 0 ? (
          <span className="rounded-full bg-bad-bg px-2.5 py-0.5 text-[11.5px] font-bold text-bad-ink">
            {dueCount} follow-up{dueCount === 1 ? '' : 's'} due
          </span>
        ) : null}
      </div>
      <p className="m-0 mb-4 text-[12.5px] text-muted">
        The people in your search. Log a touch when you talk; we&rsquo;ll keep the clock.
      </p>

      <div className="mb-4">
        <QuickAdd />
      </div>

      {contacts.length === 0 ? (
        <NetworkEmpty />
      ) : (
        <NetworkView initial={initial} today={today} />
      )}
    </div>
  );
}

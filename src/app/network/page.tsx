import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui';
import { ZoneBubble } from '@/components/ZoneBubble';
import { createClient } from '@/lib/supabase/server';
import { getLocalToday } from '@/lib/timezone';
import type { Contact, ContactInteraction } from '@/lib/types';
import { TrackView } from '@/lib/analytics/TrackView';
import { QuickAdd } from './QuickAdd';
import { ContactRow } from './ContactRow';
import { NetworkEmpty } from './NetworkEmpty';
import { groupContacts } from './follow-up';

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

  const { due, everyone } = groupContacts(contacts, today);

  return (
    <div className="mx-auto w-full max-w-[720px] pb-16">
      <TrackView event="network_viewed" props={{ contact_count: contacts.length }} />

      <div className="mb-0.5 flex flex-wrap items-center gap-2.5">
        <h1 className="m-0 text-[22px] font-bold tracking-[-0.015em]">Network</h1>
        <span className="text-[13.5px] text-muted">
          {contacts.length} {contacts.length === 1 ? 'person' : 'people'}
        </span>
        {due.length > 0 ? (
          <span className="rounded-full bg-bad-bg px-2.5 py-0.5 text-[11.5px] font-bold text-bad-ink">
            {due.length} follow-up{due.length === 1 ? '' : 's'} due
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
        <div className="flex flex-col gap-3.5">
          <ZoneBubble
            label="Follow up"
            tone="danger"
            count={
              <span className="rounded-full bg-bad-bg px-2 py-0.5 text-[11px] font-bold text-bad-ink tabular-nums">
                {due.length}
              </span>
            }
          >
            {due.length === 0 ? (
              <p className="m-0 px-1 py-1 text-[12.5px] text-muted">Nothing due. Nice.</p>
            ) : (
              due.map((c) => (
                <ContactRow key={c.id} contact={c} interactions={byContact.get(c.id) ?? []} today={today} />
              ))
            )}
          </ZoneBubble>

          <ZoneBubble
            label="Everyone"
            count={<span className="text-[12.5px] font-semibold text-muted tabular-nums">{everyone.length}</span>}
          >
            {everyone.length === 0 ? (
              <p className="m-0 px-1 py-1 text-[12.5px] text-muted">Everyone due is up top.</p>
            ) : (
              everyone.map((c) => (
                <ContactRow key={c.id} contact={c} interactions={byContact.get(c.id) ?? []} today={today} />
              ))
            )}
          </ZoneBubble>
        </div>
      )}
    </div>
  );
}

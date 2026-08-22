import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { getLocalToday } from '@/lib/timezone';
import type { Contact, ContactInteraction } from '@/lib/types';
import { AddContact } from './AddContact';
import { ContactCard } from './ContactCard';
import { TrackView } from '@/lib/analytics/TrackView';

export default async function NetworkPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  // AppShell already gates; this narrows `user` for the query below.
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
  const followUpsDue = contacts.filter(
    (c) => c.follow_up_date !== null && c.follow_up_date <= today,
  ).length;

  // Fetch all interactions once and group by contact, rather than a query per
  // card. Newest first so each card's log reads top-down.
  const interactionsByContact = new Map<string, ContactInteraction[]>();
  if (contacts.length > 0) {
    const { data: interactions } = await supabase
      .from('contact_interactions')
      .select('id, contact_id, kind, occurred_on, note')
      .eq('user_id', user.id)
      .order('occurred_on', { ascending: false });
    for (const row of interactions ?? []) {
      const list = interactionsByContact.get(row.contact_id) ?? [];
      list.push(row);
      interactionsByContact.set(row.contact_id, list);
    }
  }

  return (
    <div>
      <TrackView event="network_viewed" props={{ contact_count: contacts.length }} />
      <div className="mb-1 flex items-center gap-3">
        <h1 className="text-xl font-semibold">Network</h1>
        <span className="text-sm text-muted">
          {contacts.length} {contacts.length === 1 ? 'contact' : 'contacts'}
        </span>
        {followUpsDue > 0 ? (
          <span className="rounded-full bg-danger/10 px-2.5 py-0.5 text-xs font-semibold text-danger">
            {followUpsDue} follow-up{followUpsDue === 1 ? '' : 's'} due
          </span>
        ) : null}
      </div>
      <p className="mb-4 text-xs text-muted">
        People in your job search — recruiters, referrals, folks you met networking.
      </p>

      <div className="mb-5">
        <AddContact />
      </div>

      {contacts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center">
          <h2 className="text-sm font-semibold">No contacts yet</h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted">
            Add the people you meet during your search — a recruiter, a referral, someone from an
            event — and keep their details and your notes in one place.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {contacts.map((contact) => (
            <ContactCard
              key={contact.id}
              contact={contact}
              interactions={interactionsByContact.get(contact.id) ?? []}
              today={today}
            />
          ))}
        </div>
      )}
    </div>
  );
}

import { Alert } from '@/components/ui';
import { NavBar } from '@/components/NavBar';
import { createClient } from '@/lib/supabase/server';
import { requireAdmin } from '../guard';
import { ReviewList, type PendingCompany } from './ReviewList';

export const dynamic = 'force-dynamic';

export default async function AdminReviewPage() {
  // Server-side gate: non-admins never reach this (§4f). RLS is still the
  // authoritative data boundary underneath.
  await requireAdmin();

  const supabase = await createClient();
  // Ranked by priority (user-requested outranks seed) then recency. Open-role
  // count ranking (§4d) needs a metric discovery doesn't populate yet.
  const { data, error } = await supabase
    .from('companies')
    .select('id, name, domain, ats_platform, ats_slug, priority, created_at')
    .eq('review_status', 'pending')
    .order('priority', { ascending: false })
    .order('created_at', { ascending: true });

  const companies = (data ?? []) as PendingCompany[];

  return (
    <>
      <NavBar active="admin" isAdmin />
      <main className="mx-auto max-w-3xl px-4 py-6">
        <div className="mb-4">
          <h1 className="text-xl font-semibold">Company review</h1>
          <p className="mt-1 text-sm text-muted">
            Companies discovery flagged as possibly a staffing agency. Allow to ingest them going
            forward, or Block to exclude them and add them to the block list.
          </p>
        </div>

        {error ? (
          <Alert tone="error">Failed to load the review queue: {error.message}</Alert>
        ) : (
          <ReviewList companies={companies} />
        )}
      </main>
    </>
  );
}

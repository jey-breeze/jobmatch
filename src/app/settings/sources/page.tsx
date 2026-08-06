import { redirect } from 'next/navigation';
import { Alert, Card } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { ADAPTERS } from '@/lib/ingestion/registry';
import type { JobSource } from '@/lib/types';
import { AddSourceForm, type AdapterMeta } from './AddSourceForm';
import { SourceList } from './SourceList';

export default async function SourcesSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect('/login');

  const { data: sources, error } = await supabase
    .from('job_sources')
    .select('*')
    .eq('user_id', user.id)
    .order('created_at', { ascending: true });

  if (error) {
    return <Alert tone="error">Failed to load your sources: {error.message}</Alert>;
  }

  const adapters: AdapterMeta[] = Object.values(ADAPTERS).map((a) => ({
    type: a.type,
    label: a.label,
    description: a.description,
    keyless: a.keyless,
    configFields: a.configFields,
  }));

  return (
    <div className="space-y-6">
      <SourceList sources={(sources ?? []) as JobSource[]} adapters={adapters} />

      <Card>
        <h2 className="mb-3 text-sm font-semibold">Add a source</h2>
        <AddSourceForm adapters={adapters} />
      </Card>
    </div>
  );
}

'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createServiceClient, hasServiceRole } from '@/lib/supabase/service';
import { ADAPTERS } from '@/lib/ingestion/registry';
import { runIngestionForUser } from '@/lib/ingestion/runner';
import { scoreNewJobsForUser } from '@/lib/matching/score';
import { isLlmEnabled } from '@/lib/llm';
import { JOB_SOURCE_TYPES, type JobSourceType } from '@/lib/types';

import type { SourceFormState } from './form-state';

function isJobSourceType(value: string): value is JobSourceType {
  return (JOB_SOURCE_TYPES as readonly string[]).includes(value);
}

/** Adds a new job source — driven entirely by the adapter registry, no code change needed per source. */
export async function createSource(
  _prevState: SourceFormState,
  formData: FormData,
): Promise<SourceFormState> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.', notice: null };

  const name = String(formData.get('name') ?? '').trim();
  const typeRaw = String(formData.get('type') ?? '');

  if (!name) return { error: 'Give the source a name.', notice: null };
  if (!isJobSourceType(typeRaw)) return { error: 'Choose a valid source type.', notice: null };

  const adapter = ADAPTERS[typeRaw];
  const config: Record<string, string> = {};
  for (const field of adapter.configFields) {
    const value = String(formData.get(`config.${field.key}`) ?? '').trim();
    if (field.required && !value) {
      return { error: `"${field.label}" is required for ${adapter.label}.`, notice: null };
    }
    if (value) config[field.key] = value;
  }

  const { error } = await supabase.from('job_sources').insert({
    user_id: user.id,
    name,
    type: typeRaw,
    config,
    active: true,
  });

  if (error) return { error: `Failed to add source: ${error.message}`, notice: null };

  revalidatePath('/settings/sources');
  return { error: null, notice: `${name} added.` };
}

export interface SimpleResult {
  error: string | null;
}

export async function setSourceActive(sourceId: string, active: boolean): Promise<SimpleResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };

  const { error } = await supabase
    .from('job_sources')
    .update({ active })
    .eq('id', sourceId)
    .eq('user_id', user.id);

  if (error) return { error: `Failed to update source: ${error.message}` };

  revalidatePath('/settings/sources');
  return { error: null };
}

export async function deleteSource(sourceId: string): Promise<SimpleResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: 'You must be signed in to do that.' };

  const { error } = await supabase
    .from('job_sources')
    .delete()
    .eq('id', sourceId)
    .eq('user_id', user.id);

  if (error) return { error: `Failed to delete source: ${error.message}` };

  revalidatePath('/settings/sources');
  return { error: null };
}

export interface IngestSourceResultLike {
  sourceId?: string;
  name?: string;
  fetched?: number;
  inserted?: number;
  error?: string;
}

export interface RunIngestionResult {
  error: string | null;
  /** Non-null when the failure is a missing env var the user has to set. */
  setupHint: string | null;
  results: IngestSourceResultLike[] | null;
  /** How many newly-ingested jobs were scored for this user. */
  scored: number | null;
}

/**
 * Runs ingestion + scoring for the signed-in user.
 *
 * This calls the pipeline directly rather than POSTing to /api/cron/ingest.
 * A Server Action already runs on the server with an authenticated user, and a
 * server-side fetch back into the app would not carry the caller's session
 * cookies — that route's POST handler authenticates by session, so proxying to
 * it would always 401. The cron route stays as the scheduled entrypoint.
 */
export async function runIngestionNow(): Promise<RunIngestionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return {
      error: 'You must be signed in to do that.',
      setupHint: null,
      results: null,
      scored: null,
    };
  }

  if (!hasServiceRole()) {
    return {
      error: 'Ingestion is not configured yet.',
      setupHint:
        'Set SUPABASE_SERVICE_ROLE_KEY in your environment — ingestion writes to the shared jobs table, which requires it. Copy it from Supabase → Project Settings → API keys → service_role.',
      results: null,
      scored: null,
    };
  }

  try {
    const service = createServiceClient();
    const results = await runIngestionForUser(service, user.id);
    const scored = await scoreNewJobsForUser(service, user.id, {
      useLlm: isLlmEnabled(),
      limit: 100,
    });

    revalidatePath('/feed');
    revalidatePath('/settings/sources');

    return { error: null, setupHint: null, results, scored };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Ingestion failed.',
      setupHint: null,
      results: null,
      scored: null,
    };
  }
}

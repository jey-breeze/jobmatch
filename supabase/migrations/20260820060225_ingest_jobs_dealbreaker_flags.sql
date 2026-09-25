-- Carry dealbreaker_flags through ingestion, so newly-ingested jobs are
-- flagged on arrival rather than waiting for the next backfill.
--
-- The flags are computed in JS by `dealbreakerFlags()` (src/lib/matching/
-- features.ts), sharing DEALBREAKER_PATTERNS with the scorer, and arrive here
-- as part of the JSONB payload. Deliberately NOT recomputed in SQL: those
-- patterns use \b and (?:...), which Postgres ARE syntax reads differently
-- (\b is backspace), so a SQL translation would quietly disagree with scoring.
--
-- Insert-only, matching the existing conflict behavior: on an existing
-- fingerprint this function refreshes only staleness fields and never
-- overwrites first-seen content, and the flags are derived from that content.
--
-- Unchanged from the previous definition: SECURITY DEFINER, search_path = '',
-- and the EXECUTE grants (service_role only) — CREATE OR REPLACE preserves the
-- existing ACL.
create or replace function public.ingest_jobs(p_jobs jsonb)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  inserted_count integer;
begin
  with incoming as (
    select * from jsonb_to_recordset(p_jobs) as x(
      fingerprint       text,
      source_type       public.job_source_type,
      source_name       text,
      external_id       text,
      title             text,
      company           text,
      location          text,
      remote_mode       public.remote_mode,
      salary_min        integer,
      salary_max        integer,
      salary_currency   text,
      description       text,
      url               text,
      posted_at         timestamptz,
      dealbreaker_flags text[]
    )
  ),
  upserted as (
    insert into public.jobs (
      fingerprint, source_type, source_name, external_id, title, company,
      location, remote_mode, salary_min, salary_max, salary_currency,
      description, url, posted_at, dealbreaker_flags, last_seen_at, is_open
    )
    select
      i.fingerprint, i.source_type, i.source_name, i.external_id, i.title,
      i.company, i.location, i.remote_mode, i.salary_min, i.salary_max,
      i.salary_currency, i.description, i.url, i.posted_at,
      coalesce(i.dealbreaker_flags, '{}'), now(), true
    from incoming i
    on conflict (fingerprint) do update set
      last_seen_at = now(),
      is_open      = true,
      posted_at    = greatest(public.jobs.posted_at, excluded.posted_at)
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted) into inserted_count from upserted;

  return coalesce(inserted_count, 0);
end;
$function$;

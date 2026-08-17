-- INGESTION-BUILD-SPEC §2: users should only see jobs that are still open.
--
-- Three pieces: an ingest function that marks a job seen on every fetch (even
-- when it already exists), a reconciliation function that closes jobs no source
-- has produced in a while, and a feed view that hides closed jobs from
-- discovery while preserving a user's own decision history.

-- ----------------------------------------------------------------- ingest
-- runner.ts used `upsert(..., { ignoreDuplicates: true })`, which never touched
-- a row it had seen before — so last_seen_at could never move forward.
-- supabase-js can't do a partial-column update on conflict, so this does it in
-- SQL: insert new jobs, and on an existing fingerprint update ONLY the
-- freshness fields. Content (title/company/description/...) is left as
-- first-seen, preserving the "first cross-post wins for content" intent.
-- Returns the number of genuinely new rows (xmax = 0 ⇒ inserted, not updated).
create or replace function public.ingest_jobs(p_jobs jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  inserted_count integer;
begin
  with incoming as (
    select * from jsonb_to_recordset(p_jobs) as x(
      fingerprint     text,
      source_type     public.job_source_type,
      source_name     text,
      external_id     text,
      title           text,
      company         text,
      location        text,
      remote_mode     public.remote_mode,
      salary_min      integer,
      salary_max      integer,
      salary_currency text,
      description     text,
      url             text,
      posted_at       timestamptz
    )
  ),
  upserted as (
    insert into public.jobs (
      fingerprint, source_type, source_name, external_id, title, company,
      location, remote_mode, salary_min, salary_max, salary_currency,
      description, url, posted_at, last_seen_at, is_open
    )
    select
      i.fingerprint, i.source_type, i.source_name, i.external_id, i.title,
      i.company, i.location, i.remote_mode, i.salary_min, i.salary_max,
      i.salary_currency, i.description, i.url, i.posted_at, now(), true
    from incoming i
    on conflict (fingerprint) do update set
      last_seen_at = now(),
      is_open      = true,
      -- keep the newer posting date; greatest() ignores nulls
      posted_at    = greatest(public.jobs.posted_at, excluded.posted_at)
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted) into inserted_count from upserted;

  return coalesce(inserted_count, 0);
end;
$$;

-- ----------------------------------------------------------------- reconcile
-- Close jobs no source has produced within the staleness window. Time-window
-- rule, not per-source "absent from this run" — under cross-source dedup a
-- single row can be kept alive by any of several sources, so per-source
-- reconciliation would wrongly close jobs. Rows with a null last_seen_at (never
-- re-ingested since the column was added) are left alone rather than closed.
create or replace function public.reconcile_open_jobs(p_stale_days integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  closed_count integer;
begin
  with closed as (
    update public.jobs
       set is_open = false
     where is_open = true
       and last_seen_at is not null
       and last_seen_at < now() - make_interval(days => p_stale_days)
    returning 1
  )
  select count(*) into closed_count from closed;

  return coalesce(closed_count, 0);
end;
$$;

-- Both write the global jobs table and are for the service-role ingestion path
-- only. Same lock-down pattern as claim_llm_calls / the trigger functions.
revoke execute on function public.ingest_jobs(jsonb)          from public, anon, authenticated;
revoke execute on function public.reconcile_open_jobs(integer) from public, anon, authenticated;
grant  execute on function public.ingest_jobs(jsonb)          to service_role;
grant  execute on function public.reconcile_open_jobs(integer) to service_role;

-- ----------------------------------------------------------------- feed view
-- Redefined to hide closed jobs from discovery. A job the user has acted on
-- (any decision ⇒ l.action is not null) stays visible so the Applied/Saved/etc.
-- tabs keep their history even after the listing closes; a closed job the user
-- has NOT decided on (a pending listing) disappears.
create or replace view public.job_feed with (security_invoker = on) as
with latest as (
  select distinct on (user_id, job_id) user_id, job_id, action
    from public.decisions
   order by user_id, job_id, created_at desc
),
ever_applied as (
  select distinct user_id, job_id from public.decisions where action = 'applied'
)
select
  m.user_id, j.id as job_id, j.title, j.company, j.location, j.remote_mode,
  j.salary_min, j.salary_max, j.salary_currency, j.description, j.url,
  j.source_type, j.source_name, j.posted_at, j.first_seen_at,
  m.score, m.reasoning, m.signals, m.scored_by, m.scored_at,
  case
    when a.job_id is not null then 'applied'
    when l.action is null     then 'pending'
    else l.action::text
  end as status
from public.job_matches m
join public.jobs j          on j.id = m.job_id
left join latest l          on l.user_id = m.user_id and l.job_id = m.job_id
left join ever_applied a    on a.user_id = m.user_id and a.job_id = m.job_id
where j.is_open or l.action is not null;

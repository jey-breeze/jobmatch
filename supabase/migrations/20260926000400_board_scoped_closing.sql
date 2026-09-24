-- Groundwork for closing jobs by board (docs/INGEST-PLAN.md, PR 1).
--
-- Today reconcile_open_jobs_batch closes any open job nobody has seen for 5
-- days, whichever board it came from, so a board the daily run didn't reach
-- had its live jobs closed. The new rule: a job closes only when its own board
-- was fetched successfully, every write for that board succeeded, and the job
-- was missing from the listing. This migration adds what that needs. Nothing
-- here changes which jobs close until the runner calls the new functions
-- (PR 2); the one behavior that changes now is ownership (item 4).
--
-- 1. job_sources bookkeeping: last_success_at, last_listed_count, fail_streak,
--    first_error_at (for "gone" boards, PR 3), next_due_at (scheduling, PR 3
--    and 5), close_held_at (the mass-close guard below). Backfilled from what
--    the runner already records.
-- 2. A unique index on companies(job_source_id): every board resolves to one
--    company (checked 2026-09-24: 8,576 linked, no duplicates), and the
--    runner looks it up once per board.
-- 3. close_board_unlisted: close a board's open jobs that its latest listing
--    didn't include, with a dry-run mode, a guard against mass closes, and a
--    per-call cap so no statement nears PostgREST's 8 s timeout.
-- 4. The last board to list a job owns it. ingest_jobs used to keep the first
--    owner forever; now a feed listing sets company_id to its own board's
--    company, and touch_jobs (the rows past the insert cap) does the same when
--    told the company. A job listed on two boards then belongs to whichever
--    listed it last, so the other board's close skips it.
-- 5. reconcile_unowned_jobs_batch: the old 5-day rule, only for open jobs no
--    active global whole-board source owns (aggregators, user-added sources,
--    Workday, jobs with no company, captures).
--
-- All service role only.

-- 1. Bookkeeping ------------------------------------------------------------

alter table public.job_sources
  add column last_success_at   timestamptz,
  add column last_listed_count integer check (last_listed_count >= 0),
  add column fail_streak       integer not null default 0 check (fail_streak >= 0),
  add column first_error_at    timestamptz,
  add column next_due_at       timestamptz,
  add column close_held_at     timestamptz;

comment on column public.job_sources.last_success_at is 'When the board was last fetched and written without error.';
comment on column public.job_sources.last_listed_count is 'Postings the board listed at its last successful fetch.';
comment on column public.job_sources.fail_streak is 'Consecutive failed fetches since the last success.';
comment on column public.job_sources.first_error_at is 'Start of the current failure streak; null while healthy.';
comment on column public.job_sources.next_due_at is 'When the board should next be fetched (scheduling, not yet used).';
comment on column public.job_sources.close_held_at is 'When a close was held back as a possible mass close, awaiting a second fetch that agrees.';

update public.job_sources set
  last_success_at   = case when last_run_status = 'ok' then last_run_at end,
  last_listed_count = case when last_run_status = 'ok'
                           then nullif(substring(last_run_message from 'Fetched (\d+)'), '')::int end,
  fail_streak       = case when last_run_status = 'error' then 1 else 0 end,
  first_error_at    = case when last_run_status = 'error' then last_run_at end;

-- 2. One company per board ---------------------------------------------------

create unique index companies_job_source_id_idx
  on public.companies (job_source_id) where job_source_id is not null;

-- 3. Close what a board no longer lists --------------------------------------

-- p_fingerprints: every posting the board listed in this fetch (inserted or
-- only refreshed). Call it only after the fetch and all of that board's writes
-- succeeded; the caller owns that condition.
--
-- The guard: if the jobs to close are at least 10 and over half the board's
-- open jobs, that looks more like a broken response, a company rename or a
-- change to our fingerprint code than real hiring news. The first such fetch
-- only records close_held_at and closes nothing; a second fetch within 7 days
-- that still wants the mass close goes ahead. A fetch that doesn't trip the
-- guard clears the hold.
--
-- At most p_max_close rows close per call (the jobs table has 15 indexes, and
-- 2,000 row updates once took 7.7 s cold); `remaining` says how many are left,
-- and the caller calls again. A dry run writes nothing and reports what would
-- happen.
create or replace function public.close_board_unlisted(
  p_source_id    uuid,
  p_fingerprints text[],
  p_dry_run      boolean default true,
  p_max_close    integer default 500
)
 returns table (open_owned integer, would_close integer, closed integer, held boolean, remaining integer)
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_company  uuid;
  v_type     public.job_source_type;
  v_held_at  timestamptz;
  v_open     integer;
  v_would    integer;
  v_mass     boolean;
  v_closed   integer := 0;
begin
  select c.id, s.type, s.close_held_at
    into v_company, v_type, v_held_at
    from public.job_sources s
    join public.companies c on c.job_source_id = s.id
   where s.id = p_source_id and s.user_id is null and s.active;

  -- Not a global board with a company: it owns nothing, so it closes nothing.
  if v_company is null then
    return query select 0, 0, 0, false, 0;
    return;
  end if;

  select count(*)::integer,
         count(*) filter (where not (j.fingerprint = any(coalesce(p_fingerprints, '{}'))))::integer
    into v_open, v_would
    from public.jobs j
   where j.company_id = v_company and j.source_type = v_type and j.is_open;

  v_mass := v_would >= 10 and v_would * 2 > v_open;

  if v_mass and (v_held_at is null or v_held_at < now() - interval '7 days') then
    if not p_dry_run then
      update public.job_sources set close_held_at = now() where id = p_source_id;
    end if;
    return query select v_open, v_would, 0, true, v_would;
    return;
  end if;

  if p_dry_run then
    return query select v_open, v_would, 0, false, v_would;
    return;
  end if;

  if v_held_at is not null then
    update public.job_sources set close_held_at = null where id = p_source_id;
  end if;

  with victims as (
    select j.id
      from public.jobs j
     where j.company_id = v_company and j.source_type = v_type and j.is_open
       and not (j.fingerprint = any(coalesce(p_fingerprints, '{}')))
     limit greatest(coalesce(p_max_close, 500), 0)
     for update skip locked
  )
  update public.jobs j set is_open = false from victims v where j.id = v.id;
  get diagnostics v_closed = row_count;

  return query select v_open, v_would, v_closed, false, v_would - v_closed;
end;
$function$;

revoke all on function public.close_board_unlisted(uuid, text[], boolean, integer) from public, anon, authenticated;
grant execute on function public.close_board_unlisted(uuid, text[], boolean, integer) to service_role;

-- 4. The last board to list a job owns it ------------------------------------

-- ingest_jobs as before (migrations 20260924000200 and 20260924000500), with
-- one change in the conflict branch: a feed listing takes ownership
-- (coalesce(excluded, existing)) instead of the first owner keeping it.
create or replace function public.ingest_jobs(p_jobs jsonb)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  inserted_count integer;
begin
  update public.jobs j set
    source_type             = i.source_type,
    source_name             = i.source_name,
    external_id             = i.external_id,
    title                   = i.title,
    company                 = i.company,
    company_id              = coalesce(i.company_id, j.company_id),
    location                = i.location,
    remote_mode             = i.remote_mode,
    salary_min              = i.salary_min,
    salary_max              = i.salary_max,
    salary_currency         = i.salary_currency,
    salary_period           = coalesce(i.salary_period, 'year'),
    description             = i.description,
    url                     = i.url,
    posted_at               = coalesce(i.posted_at, j.posted_at),
    dealbreaker_flags       = coalesce(i.dealbreaker_flags, '{}'),
    education_level         = i.education_level,
    education_equivalent_ok = coalesce(i.education_equivalent_ok, false),
    years_experience_min    = i.years_experience_min,
    seniority_level         = i.seniority_level,
    sponsorship             = coalesce(i.sponsorship, 'unstated'),
    travel_required         = coalesce(i.travel_required, false),
    employment_type         = coalesce(i.employment_type, 'unstated'),
    synopsis                = null,
    requirements            = null
  from jsonb_to_recordset(p_jobs) as i(
    fingerprint             text,
    source_type             public.job_source_type,
    source_name             text,
    external_id             text,
    title                   text,
    company                 text,
    company_id              uuid,
    location                text,
    remote_mode             public.remote_mode,
    salary_min              integer,
    salary_max              integer,
    salary_currency         text,
    salary_period           text,
    description             text,
    url                     text,
    posted_at               timestamptz,
    dealbreaker_flags       text[],
    education_level         text,
    education_equivalent_ok boolean,
    years_experience_min    integer,
    seniority_level         public.seniority_level,
    sponsorship             text,
    travel_required         boolean,
    employment_type         text
  )
  where j.fingerprint = i.fingerprint
    and j.source_type = 'extension'
    and i.source_type <> 'extension';

  with incoming as (
    select * from jsonb_to_recordset(p_jobs) as x(
      fingerprint             text,
      source_type             public.job_source_type,
      source_name             text,
      external_id             text,
      title                   text,
      company                 text,
      company_id              uuid,
      location                text,
      remote_mode             public.remote_mode,
      salary_min              integer,
      salary_max              integer,
      salary_currency         text,
      salary_period           text,
      description             text,
      url                     text,
      posted_at               timestamptz,
      dealbreaker_flags       text[],
      education_level         text,
      education_equivalent_ok boolean,
      years_experience_min    integer,
      seniority_level         public.seniority_level,
      sponsorship             text,
      travel_required         boolean,
      employment_type         text
    )
  ),
  upserted as (
    insert into public.jobs (
      fingerprint, source_type, source_name, external_id, title, company,
      company_id, location, remote_mode, salary_min, salary_max,
      salary_currency, salary_period, description, url, posted_at,
      dealbreaker_flags, education_level, education_equivalent_ok,
      years_experience_min, seniority_level, sponsorship, travel_required,
      employment_type, last_seen_at, is_open
    )
    select
      i.fingerprint, i.source_type, i.source_name, i.external_id, i.title,
      i.company, i.company_id, i.location, i.remote_mode, i.salary_min,
      i.salary_max, i.salary_currency, coalesce(i.salary_period, 'year'),
      i.description, i.url, i.posted_at,
      coalesce(i.dealbreaker_flags, '{}'),
      i.education_level,
      coalesce(i.education_equivalent_ok, false),
      i.years_experience_min,
      i.seniority_level,
      coalesce(i.sponsorship, 'unstated'),
      coalesce(i.travel_required, false),
      coalesce(i.employment_type, 'unstated'),
      now(), true
    from incoming i
    on conflict (fingerprint) do update set
      last_seen_at = case
        when excluded.source_type <> 'extension' or public.jobs.source_type = 'extension' then now()
        else public.jobs.last_seen_at end,
      is_open      = case
        when excluded.source_type <> 'extension' or public.jobs.source_type = 'extension' then true
        else public.jobs.is_open end,
      posted_at    = case
        when excluded.source_type <> 'extension' or public.jobs.source_type = 'extension'
          then greatest(public.jobs.posted_at, excluded.posted_at)
        else public.jobs.posted_at end,
      company_id   = case
        when excluded.source_type <> 'extension'
          then coalesce(excluded.company_id, public.jobs.company_id)
        else public.jobs.company_id end
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted) into inserted_count from upserted;

  return coalesce(inserted_count, 0);
end;
$function$;

-- touch_jobs gains the listing board's company. The old one-argument form is
-- replaced; a call without p_company_id behaves exactly as before.
drop function public.touch_jobs(text[]);

create function public.touch_jobs(p_fingerprints text[], p_company_id uuid default null)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  touched integer;
begin
  update public.jobs
     set last_seen_at = now(),
         is_open      = true,
         company_id   = coalesce(p_company_id, company_id)
   where fingerprint = any(p_fingerprints)
     and source_type <> 'extension';
  get diagnostics touched = row_count;
  return touched;
end;
$function$;

revoke all on function public.touch_jobs(text[], uuid) from public, anon, authenticated;
grant execute on function public.touch_jobs(text[], uuid) to service_role;

-- 5. The 5-day rule, for jobs no board can vouch for --------------------------

-- p_whole_board_types: the source types whose adapters return a board's whole
-- listing (the runner passes them from the adapters' own flag), so their jobs
-- close by board instead. Everything else keeps the time rule.
create or replace function public.reconcile_unowned_jobs_batch(
  p_stale_days        integer,
  p_batch             integer,
  p_whole_board_types public.job_source_type[]
)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  closed_count integer;
begin
  with victims as (
    select j.id
      from public.jobs j
     where j.is_open = true
       and j.last_seen_at is not null
       and j.last_seen_at < now() - make_interval(days => p_stale_days)
       and not exists (
         select 1
           from public.companies c
           join public.job_sources s on s.id = c.job_source_id
          where c.id = j.company_id
            and s.active
            and s.user_id is null
            and s.type = j.source_type
            and s.type = any(coalesce(p_whole_board_types, '{}'))
       )
     order by j.last_seen_at
     limit p_batch
     for update of j skip locked
  ),
  updated as (
    update public.jobs j set is_open = false from victims v where j.id = v.id returning 1
  )
  select count(*) into closed_count from updated;

  return coalesce(closed_count, 0);
end;
$function$;

revoke all on function public.reconcile_unowned_jobs_batch(integer, integer, public.job_source_type[]) from public, anon, authenticated;
grant execute on function public.reconcile_unowned_jobs_batch(integer, integer, public.job_source_type[]) to service_role;

notify pgrst, 'reload schema';

-- Jobs captured with the browser extension (source_type 'extension').
--
-- A capture's content comes from one user's browser, so it can't be trusted
-- the way a feed can. Captured jobs are therefore private to whoever captured
-- them: a job only reaches a feed through that user's own job_matches row, and
-- everything that reads the shared index skips them (scoreNewJobsForUser,
-- onboarding counts and preview, in code; onboarding_counts, below).
--
-- 1. ingest_jobs
--    a. A feed that finds a job someone captured first (same fingerprint)
--       replaces the capture with its own data. Otherwise the capture would
--       stay the only copy, and a real listing would be hidden from everyone
--       but the person who captured it.
--    b. A capture that lands on a feed's job (same fingerprint) changes
--       nothing on it: it must not reopen a closed listing or keep a stale one
--       alive by refreshing last_seen_at. Recapturing a captured job does
--       refresh it; the user has just seen it live.
-- 2. onboarding_counts skips captured jobs.
-- 3. A hash index on jobs.url for the capture route's lookup by URL (equality
--    only, and far smaller than a btree over 150k URLs).

create or replace function public.ingest_jobs(p_jobs jsonb)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  inserted_count integer;
begin
  -- 1a. Promote captures a feed has now found. A separate statement from the
  -- insert below: one statement can't modify the same row twice.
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
    -- Both were derived from the captured description.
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
      -- 1b. A feed sighting refreshes; so does a recapture of a capture. A
      -- capture landing on a feed's job leaves it exactly as it was.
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
      -- Heals rows that predate the column without overwriting a link that is
      -- already there.
      company_id   = coalesce(public.jobs.company_id, excluded.company_id)
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted) into inserted_count from upserted;

  return coalesce(inserted_count, 0);
end;
$function$;

create or replace function public.onboarding_counts(
  p_titles text[] default '{}'::text[],
  p_locations text[] default '{}'::text[],
  p_remote text[] default '{}'::text[],
  p_dealbreakers text[] default '{}'::text[],
  p_floor integer default null::integer,
  p_hide_unlisted boolean default false,
  p_target integer default null::integer,
  p_seniority text[] default '{}'::text[]
)
 returns table(total bigint, remote bigint, disclosed bigint, unlisted bigint, at_target bigint)
 language plpgsql
 stable
 set search_path to ''
as $function$
declare
  title_clause  text := 'true';
  place_clause  text;
  where_place   text := 'true';
  sql           text;
begin
  if coalesce(array_length(p_titles, 1), 0) > 0 then
    select string_agg(format('j.title ilike %L', '%' || t || '%'), ' or ')
      into title_clause
      from unnest(p_titles) as t
     where length(trim(t)) > 0;
    title_clause := coalesce('(' || title_clause || ')', 'true');
  end if;

  if coalesce(array_length(p_locations, 1), 0) > 0 then
    select string_agg(format('j.location ilike %L', '%' || l || '%'), ' or ')
      into place_clause
      from unnest(p_locations) as l
     where length(trim(l)) > 0
       and lower(trim(l)) <> 'anywhere in the us';
  end if;

  if place_clause is not null and place_clause <> '' then
    where_place := format('(j.remote_mode = ''remote'' or %s)', place_clause);
  end if;

  sql := format($q$
    select
      count(*)                                                        as total,
      count(*) filter (where j.remote_mode = 'remote')                as remote,
      count(j.salary_max)                                             as disclosed,
      count(*) filter (where j.salary_max is null)                    as unlisted,
      count(*) filter (where %s)                                      as at_target
    from public.jobs j
    where j.is_open
      and j.source_type <> 'extension'
      and %s
      and %s
      and (%L::text[] = '{}' or not (j.dealbreaker_flags && %L::text[]))
      and (%s is null or j.salary_max is null or j.salary_max >= %s)
      and (%L::boolean is false or j.salary_max is not null)
      and (%L::text[] = '{}' or j.remote_mode is null or j.remote_mode::text = any(%L::text[]))
  $q$,
    case when p_target is null then 'false'
         else format('j.salary_max >= %s', p_target) end,
    title_clause,
    where_place,
    p_dealbreakers, p_dealbreakers,
    coalesce(p_floor::text, 'null'), coalesce(p_floor::text, 'null'),
    p_hide_unlisted,
    p_remote, p_remote
  );

  return query execute sql;
end;
$function$;

create index if not exists jobs_url_hash_idx on public.jobs using hash (url);

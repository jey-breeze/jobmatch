-- Keep a relisted job's apply link current.
--
-- A posting's fingerprint is its company, title and location, so when an
-- employer takes a job down and reposts it (a new id and link, same title and
-- place), or renames one to match an older row, the new listing lands on the
-- existing row. The conflict branch refreshed last_seen_at, is_open, posted_at
-- and company_id, but kept the row's old url and external_id: the feed then
-- linked to the posting that was taken down. Found on 2026-09-25 checking the
-- first shadow close: Varda's live "Inventory Specialist" (8002952003) matched
-- an older row still linking to 7964197003, which the board no longer lists.
--
-- Now a listing from the same platform as the row also brings its url,
-- external_id and source_name. Only the same platform: a job listed on its own
-- board and on an aggregator would otherwise swap links every run. Rows saved
-- by the extension are still upgraded wholesale by the first statement.
--
-- Postings past a board's per-run cap are only touched (touch_jobs), not
-- upserted, so theirs refresh once they fall within the cap.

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
        else public.jobs.company_id end,
      url          = case
        when excluded.source_type = public.jobs.source_type and excluded.source_type <> 'extension'
          then excluded.url
        else public.jobs.url end,
      external_id  = case
        when excluded.source_type = public.jobs.source_type and excluded.source_type <> 'extension'
          then excluded.external_id
        else public.jobs.external_id end,
      source_name  = case
        when excluded.source_type = public.jobs.source_type and excluded.source_type <> 'extension'
          then excluded.source_name
        else public.jobs.source_name end
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted) into inserted_count from upserted;

  return coalesce(inserted_count, 0);
end;
$function$;

notify pgrst, 'reload schema';

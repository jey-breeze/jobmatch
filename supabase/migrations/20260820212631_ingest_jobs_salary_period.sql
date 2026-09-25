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
      fingerprint             text,
      source_type             public.job_source_type,
      source_name             text,
      external_id             text,
      title                   text,
      company                 text,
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
      location, remote_mode, salary_min, salary_max, salary_currency,
      salary_period, description, url, posted_at, dealbreaker_flags,
      education_level, education_equivalent_ok, years_experience_min,
      seniority_level, sponsorship, travel_required, employment_type,
      last_seen_at, is_open
    )
    select
      i.fingerprint, i.source_type, i.source_name, i.external_id, i.title,
      i.company, i.location, i.remote_mode, i.salary_min, i.salary_max,
      i.salary_currency, coalesce(i.salary_period, 'year'),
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
      last_seen_at = now(),
      is_open      = true,
      posted_at    = greatest(public.jobs.posted_at, excluded.posted_at)
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted) into inserted_count from upserted;

  return coalesce(inserted_count, 0);
end;
$function$;

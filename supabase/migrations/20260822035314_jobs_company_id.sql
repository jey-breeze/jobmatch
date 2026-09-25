-- Link a posting to the company that posted it.
--
-- 99.9% of jobs come from Greenhouse/Ashby/Lever boards where the source IS
-- one company, so this is a real foreign key rather than a fuzzy name match.
-- Matching on the `jobs.company` text only resolved 55% and would have been a
-- guess besides. Unblocks company enrichment (headcount, industry, stage),
-- logos, and the "you know someone here" join against contacts.
--
-- ON DELETE SET NULL: discovery marks companies unreachable and may prune
-- them, and a dead company row must not take live postings with it.
alter table public.jobs
  add column if not exists company_id uuid references public.companies (id) on delete set null;

create index if not exists jobs_company_id_idx on public.jobs (company_id);

-- The ingest RPC now carries it. Resolved app-side from the job_source the
-- fetch ran against, so no string is parsed at write time.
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
      last_seen_at = now(),
      is_open      = true,
      posted_at    = greatest(public.jobs.posted_at, excluded.posted_at),
      -- Heals rows that predate the column without overwriting a link that is
      -- already there.
      company_id   = coalesce(public.jobs.company_id, excluded.company_id)
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted) into inserted_count from upserted;

  return coalesce(inserted_count, 0);
end;
$function$;

-- Backfill, run by hand after this migration and not part of it: it parsed the
-- slug out of `source_name` ("Greenhouse: humaninterest" -> "humaninterest")
-- once, against a known format, and linked 71,403 of 71,469 rows to 5,321
-- companies. It ran in 20,000-row batches because a single update exceeded the
-- statement timeout. A fresh database has no rows, so a rebuild needs nothing
-- here. New rows never take this path; the app resolves company_id from the
-- job_source the fetch ran against.

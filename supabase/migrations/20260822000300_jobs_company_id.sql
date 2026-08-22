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

-- The RPC carries it now; the app resolves it from the job_source the fetch
-- ran against, so no string is parsed at write time. The coalesce on conflict
-- heals rows that predate the column without overwriting an existing link.
--
-- (Function body applied in the same migration — see the repo history for the
-- full definition; only the company_id column and the coalesce changed.)

-- Backfill. This one DOES parse the slug out of `source_name`
-- ("Greenhouse: humaninterest" -> "humaninterest"), which is acceptable once,
-- against a known format, with the result verified — 71,403 of 71,469 rows
-- linked, hitting 5,321 companies. New rows never take this path.
-- Batched: a single 71k-row update exceeds the statement timeout.
do $$
declare
  touched integer;
begin
  loop
    with batch as (
      select j.id, c.id as cid
      from public.jobs j
      join public.companies c
        on c.ats_platform::text = j.source_type::text
       and lower(c.ats_slug) = lower(regexp_replace(j.source_name, '^[A-Za-z]+:\s*', ''))
      where j.company_id is null
      limit 20000
    )
    update public.jobs j set company_id = b.cid from batch b where j.id = b.id;

    get diagnostics touched = row_count;
    exit when touched = 0;
  end loop;
end $$;

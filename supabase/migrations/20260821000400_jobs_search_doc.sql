-- A searchable index of each posting's text, so scoring never ships the text.
--
-- The onboarding panel needs "how many of this user's skills appear in this
-- job" for every job in the filtered set. Doing that in the app meant fetching
-- descriptions: 3.8MB per refresh for a typical filter, on a screen retriggered
-- by every chip tap. Doing it in SQL without a stored vector meant recomputing
-- to_tsvector once per skill per row — measured at 11.6s for 714 jobs.
--
-- Reading less text was measured and rejected: skills sit deep in the
-- requirements section, so capping at the first 3,000 characters loses the
-- skill hits for 35% of jobs that have any, and 1,500 characters loses 71%.
--
-- A plain column with a trigger rather than GENERATED ALWAYS AS ... STORED:
-- the generated form rewrites all 105k rows under an ACCESS EXCLUSIVE lock,
-- which on a 456MB table is a multi-minute outage. Adding a nullable column is
-- instant and the trigger keeps it correct from here on.
alter table public.jobs add column if not exists search_doc tsvector;

create or replace function public.jobs_search_doc_refresh()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  new.search_doc := to_tsvector(
    'english',
    coalesce(new.title, '') || ' ' || coalesce(new.description, '')
  );
  return new;
end;
$$;

drop trigger if exists jobs_search_doc on public.jobs;
create trigger jobs_search_doc
  before insert or update of title, description on public.jobs
  for each row execute function public.jobs_search_doc_refresh();

create index if not exists jobs_search_doc_idx on public.jobs using gin (search_doc);

-- Catch-up for rows that predate the trigger. Batched: tokenising every row in
-- one statement exceeds the statement timeout (20k rows finished in about half
-- a minute, 30k did not). Loop until it returns 0.
--
-- Server-side because the alternative is one HTTP round trip per row —
-- PostgREST can only set a uniform value across a batch, so it cannot express
-- "touch this row without changing it".
create or replace function public.backfill_search_doc(p_limit integer default 10000)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  touched integer;
begin
  with batch as (
    select id from public.jobs where search_doc is null limit p_limit
  )
  update public.jobs j set title = j.title
    from batch b where j.id = b.id;

  get diagnostics touched = row_count;
  return touched;
end;
$$;

-- Maintenance only; a signed-in user has no reason to invoke it.
revoke execute on function public.backfill_search_doc(integer) from public, anon, authenticated;

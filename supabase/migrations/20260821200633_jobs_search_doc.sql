-- A searchable index of each posting's text, so scoring never has to ship the
-- text itself.
--
-- The onboarding panel needs "how many of this user's skills appear in this
-- job" for every job in the filtered set. Doing that in the app meant fetching
-- descriptions: 3.8MB per panel refresh for a typical filter, on a screen the
-- user retriggers with every chip tap. Doing it in SQL without a stored vector
-- meant recomputing to_tsvector once per skill per row — measured at 11.6s for
-- 714 jobs. Storing the vector once makes it an indexed lookup, and the text
-- stays in the database.
--
-- Reading less text was measured and rejected: skills sit deep in the
-- requirements section, so capping at the first 3,000 characters loses the
-- skill hits for 35% of jobs that have any, and 1,500 characters loses 71%.
--
-- A plain column with a trigger rather than GENERATED ALWAYS AS ... STORED:
-- the generated form rewrites all 105k rows under an ACCESS EXCLUSIVE lock,
-- which on 456MB is a multi-minute outage. Adding a nullable column is
-- instant, the trigger keeps it correct from here on, and the existing rows
-- are backfilled in batches afterwards.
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

-- Fires on insert and on any edit to the text it summarises, so ingestion and
-- any later correction both keep it in step without the callers knowing.
drop trigger if exists jobs_search_doc on public.jobs;
create trigger jobs_search_doc
  before insert or update of title, description on public.jobs
  for each row execute function public.jobs_search_doc_refresh();

create index if not exists jobs_search_doc_idx on public.jobs using gin (search_doc);

-- Tracks which pipeline created a companies row, so a burst of unreachable
-- inserts can be attributed to its actual source (discover / seed / seed-list)
-- instead of reconstructed after the fact from timing + resolve-rate
-- guesswork. Nullable: the ~4000 rows that already exist predate this column
-- and their provenance is genuinely unknown (often mixed, from overlapping
-- runs) -- not worth guessing at. Every new insert from here on always sets
-- it; see worker/registry/candidates.ts.

create type public.company_discovery_source as enum ('discover', 'seed', 'seed_list');

alter table public.companies
  add column discovered_via public.company_discovery_source;

comment on column public.companies.discovered_via is
  'Which pipeline created this row: discover (Common Crawl), seed (hardcoded seeds.ts list), or seed_list (curated CSV). Null for rows created before this column existed.';

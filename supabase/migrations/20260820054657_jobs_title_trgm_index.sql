-- Fast title counts for the onboarding live-match panel.
--
-- Onboarding shows a running match count that updates on every input
-- (debounced ~250ms). Those counts filter `jobs` by title with ILIKE against
-- the user's target titles. Measured before this index, on ~104k rows:
--
--   Seq Scan on jobs ... Rows Removed by Filter: 103737
--   Execution Time: 7118 ms
--
-- Seven seconds per keystroke-batch is unusable for a live panel, so the
-- pattern match needs an index. A GIN trigram index is the right shape here:
-- the predicate is a leading-wildcard ILIKE ('%product designer%'), which
-- btree cannot serve at all.
create extension if not exists pg_trgm;

create index if not exists jobs_title_trgm_idx
  on public.jobs using gin (title gin_trgm_ops);

-- Every onboarding count is scoped to open roles, and ~2/3 of the table is
-- closed. A partial index on the open set keeps the postings we actually count
-- in a much smaller structure, and lets the planner combine it with the
-- trigram scan via a bitmap AND.
create index if not exists jobs_open_posted_idx
  on public.jobs (posted_at desc nulls last)
  where is_open;

-- Precomputed deal-breaker flags, so the onboarding panel can count them.
--
-- Deal-breakers are currently detected per-job in JS (DEALBREAKER_PATTERNS in
-- src/lib/matching/features.ts) by regex over title + description + location.
-- That works fine when scoring one job at a time, but the onboarding Refine
-- screen needs "how many of your matches would this rule out?" as a live count
-- over the whole table — which JS-per-row cannot answer.
--
-- Stored as a text[] of the flags a job trips rather than one boolean column
-- per flag: a single GIN index then answers "exclude jobs tripping ANY of the
-- user's deal-breakers" with one indexed overlap test —
--
--   where not (dealbreaker_flags && array['on_call','travel'])
--
-- — and adding or renaming a pattern later is a backfill, not a migration.
--
-- Values are the `Dealbreaker` union from src/lib/types.ts: travel, on_call,
-- onsite_required, no_sponsorship, contract_only, security_clearance,
-- unpaid_equity_only.
--
-- Deliberately NOT a generated column: the patterns are JS regexes using \b,
-- \d{1,3} and (?:...). Postgres ARE syntax treats \b as backspace, not a word
-- boundary, so a hand-translated SQL regex would silently disagree with the
-- scorer. The flags are written by the same JS patterns that score jobs —
-- one source of truth — via `npm run backfill-dealbreakers` and at ingestion.
alter table public.jobs
  add column if not exists dealbreaker_flags text[] not null default '{}';

create index if not exists jobs_dealbreaker_flags_idx
  on public.jobs using gin (dealbreaker_flags);

comment on column public.jobs.dealbreaker_flags is
  'Deal-breakers this posting trips, from DEALBREAKER_PATTERNS in src/lib/matching/features.ts. Written by ingestion and worker/backfill-dealbreakers.ts — never hand-edited.';

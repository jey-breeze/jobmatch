-- Deterministic facts extracted from each posting's own text.
--
-- These are the hard filters search needs — education, experience,
-- sponsorship, travel, employment type — and all of them are regular enough in
-- real postings to read with patterns (src/lib/ingestion/job-facts.ts). Kept
-- deterministic rather than LLM-extracted because across 100k+ rows that is not
-- only far cheaper, it is testable and cannot invent a requirement the posting
-- never stated. The fuzzy work (skill taxonomy, industry classification) is a
-- separate pass.
--
-- Nullable by design. NULL means "the posting doesn't say", which is a
-- different fact from "no". A job that never mentions sponsorship is not a job
-- that refuses it, and a search that conflates the two would silently hide
-- thousands of viable roles from the people who most need them.
alter table public.jobs
  add column if not exists education_level        text,
  add column if not exists education_equivalent_ok boolean not null default false,
  add column if not exists years_experience_min   integer,
  add column if not exists seniority_level        public.seniority_level,
  add column if not exists sponsorship            text not null default 'unstated',
  add column if not exists travel_required        boolean not null default false,
  add column if not exists employment_type        text not null default 'unstated';

alter table public.jobs drop constraint if exists jobs_education_level_check;
alter table public.jobs add constraint jobs_education_level_check
  check (education_level is null
         or education_level in ('associates', 'bachelors', 'masters', 'phd'));

alter table public.jobs drop constraint if exists jobs_sponsorship_check;
alter table public.jobs add constraint jobs_sponsorship_check
  check (sponsorship in ('offered', 'not_offered', 'unstated'));

alter table public.jobs drop constraint if exists jobs_employment_type_check;
alter table public.jobs add constraint jobs_employment_type_check
  check (employment_type in ('full_time', 'contract', 'internship', 'unstated'));

alter table public.jobs drop constraint if exists jobs_years_experience_check;
alter table public.jobs add constraint jobs_years_experience_check
  check (years_experience_min is null
         or (years_experience_min >= 0 and years_experience_min <= 50));

-- Partial indexes: every one of these is queried alongside `is_open`, and the
-- closed rows are dead weight in the index.
create index if not exists jobs_education_level_idx
  on public.jobs (education_level) where is_open;
create index if not exists jobs_years_experience_idx
  on public.jobs (years_experience_min) where is_open;
create index if not exists jobs_seniority_level_idx
  on public.jobs (seniority_level) where is_open;
create index if not exists jobs_employment_type_idx
  on public.jobs (employment_type) where is_open;

comment on column public.jobs.education_level is
  'Highest degree the posting REQUIRES (preferred degrees excluded). NULL = not stated.';
comment on column public.jobs.education_equivalent_ok is
  'Posting accepts "or equivalent experience" — the degree is stated but is not a hard gate.';
comment on column public.jobs.sponsorship is
  'offered | not_offered | unstated. "unstated" is NOT "not_offered".';

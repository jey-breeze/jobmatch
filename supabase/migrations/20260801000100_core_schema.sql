-- JobMatch core schema
-- Multi-tenant from day one: every user-owned table is keyed by user_id and
-- protected by RLS. `jobs` is deliberately GLOBAL (public listings, deduped
-- once across all tenants); the per-user surface is `job_matches`.

-- ---------------------------------------------------------------- enums

create type job_source_type as enum (
  'remotive', 'remoteok', 'greenhouse', 'lever', 'ashby',
  'adzuna', 'usajobs', 'linkedin_email'
);

create type remote_mode as enum ('remote', 'hybrid', 'onsite');

create type seniority_level as enum (
  'intern', 'junior', 'mid', 'senior', 'staff',
  'principal', 'director', 'vp', 'exec'
);

create type company_size as enum (
  'seed', 'early', 'growth', 'midmarket', 'large', 'enterprise'
);

create type dealbreaker as enum (
  'travel', 'on_call', 'onsite_required', 'no_sponsorship',
  'contract_only', 'security_clearance', 'unpaid_equity_only'
);

create type decision_action as enum ('approve', 'deny', 'save', 'applied');

create type score_source as enum ('llm', 'heuristic', 'learned');

-- ---------------------------------------------------------------- profiles

create table public.profiles (
  id                      uuid primary key references auth.users (id) on delete cascade,
  email                   text,
  full_name               text,

  -- structured onboarding answers (never free text, so scoring can consume them)
  target_titles           text[]            not null default '{}',
  seniority               seniority_level[] not null default '{}',
  industries              text[]            not null default '{}',
  locations               text[]            not null default '{}',
  remote_modes            remote_mode[]     not null default '{}',
  min_salary              integer,
  salary_currency         text              not null default 'USD',
  company_sizes           company_size[]    not null default '{}',
  dealbreakers            dealbreaker[]     not null default '{}',

  onboarding_completed_at timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

-- ---------------------------------------------------------------- resumes

create table public.resumes (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  file_path    text not null,               -- path in the `resumes` storage bucket
  file_name    text,
  mime_type    text,
  raw_text     text,
  -- { skills: [], years_experience: n, titles: [], industries: [], seniority: '' }
  parsed       jsonb not null default '{}'::jsonb,
  parse_status text  not null default 'pending'
                 check (parse_status in ('pending', 'parsed', 'failed')),
  parse_error  text,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now()
);

create index resumes_user_active_idx on public.resumes (user_id, is_active);

-- ---------------------------------------------------------------- job_sources

create table public.job_sources (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  name              text not null,
  type              job_source_type not null,
  -- adapter-specific: { board_token, company, query, location, api_key, app_id, ... }
  config            jsonb not null default '{}'::jsonb,
  active            boolean not null default true,
  last_run_at       timestamptz,
  last_run_status   text check (last_run_status in ('ok', 'error')),
  last_run_message  text,
  last_run_job_count integer,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index job_sources_user_active_idx on public.job_sources (user_id, active);

-- ---------------------------------------------------------------- jobs (global)

create table public.jobs (
  id              uuid primary key default gen_random_uuid(),
  -- normalized(company|title|location) hash — the cross-board dedupe key
  fingerprint     text not null unique,
  source_type     job_source_type not null,
  source_name     text,
  external_id     text,
  title           text not null,
  company         text not null,
  location        text,
  remote_mode     remote_mode,
  salary_min      integer,
  salary_max      integer,
  salary_currency text,
  description     text,
  url             text not null,
  posted_at       timestamptz,
  first_seen_at   timestamptz not null default now(),
  raw             jsonb
);

create index jobs_posted_at_idx  on public.jobs (posted_at desc nulls last);
create index jobs_company_idx    on public.jobs (lower(company));

-- ---------------------------------------------------------------- job_matches

create table public.job_matches (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  job_id     uuid not null references public.jobs (id) on delete cascade,
  score      integer not null check (score between 0 and 100),
  reasoning  text,
  -- { features: {...}, contributions: {...}, blend: {...} } — powers "why this matched"
  signals    jsonb not null default '{}'::jsonb,
  scored_by  score_source not null default 'heuristic',
  model      text,
  scored_at  timestamptz not null default now(),
  unique (user_id, job_id)
);

create index job_matches_user_score_idx on public.job_matches (user_id, score desc);

-- ---------------------------------------------------------------- decisions

-- Append-only event log. Current status is derived (see job_feed view); the
-- full history is what the learning layer trains on.
create table public.decisions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  job_id      uuid not null references public.jobs (id) on delete cascade,
  action      decision_action not null,
  reason_tags text[] not null default '{}',
  notes       text,
  created_at  timestamptz not null default now()
);

create index decisions_user_job_idx     on public.decisions (user_id, job_id, created_at desc);
create index decisions_user_created_idx on public.decisions (user_id, created_at desc);

-- ---------------------------------------------------------------- scoring_weights

create table public.scoring_weights (
  user_id          uuid primary key references auth.users (id) on delete cascade,
  weights          jsonb   not null default '{}'::jsonb,
  token_affinities jsonb   not null default '{}'::jsonb,
  decision_count   integer not null default 0,
  updated_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------- feed view

-- security_invoker = on so the querying user's RLS still applies.
create view public.job_feed with (security_invoker = on) as
with latest as (
  select distinct on (user_id, job_id)
         user_id, job_id, action
    from public.decisions
   order by user_id, job_id, created_at desc
),
ever_applied as (
  select distinct user_id, job_id
    from public.decisions
   where action = 'applied'
)
select
  m.user_id,
  j.id            as job_id,
  j.title,
  j.company,
  j.location,
  j.remote_mode,
  j.salary_min,
  j.salary_max,
  j.salary_currency,
  j.description,
  j.url,
  j.source_type,
  j.source_name,
  j.posted_at,
  j.first_seen_at,
  m.score,
  m.reasoning,
  m.signals,
  m.scored_by,
  m.scored_at,
  case
    when a.job_id is not null then 'applied'
    when l.action is null     then 'pending'
    else l.action::text
  end as status
from public.job_matches m
join public.jobs j          on j.id = m.job_id
left join latest l          on l.user_id = m.user_id and l.job_id = m.job_id
left join ever_applied a    on a.user_id = m.user_id and a.job_id = m.job_id;

-- ---------------------------------------------------------------- RLS

alter table public.profiles        enable row level security;
alter table public.resumes         enable row level security;
alter table public.job_sources     enable row level security;
alter table public.jobs            enable row level security;
alter table public.job_matches     enable row level security;
alter table public.decisions       enable row level security;
alter table public.scoring_weights enable row level security;

-- owner-scoped tables
create policy "own profile"          on public.profiles
  for all to authenticated using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create policy "own resumes"          on public.resumes
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "own job_sources"      on public.job_sources
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "own job_matches"      on public.job_matches
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "own decisions"        on public.decisions
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "own scoring_weights"  on public.scoring_weights
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- jobs: public listings, readable by any signed-in user. Writes are
-- service-role only (ingestion), which bypasses RLS.
create policy "read jobs" on public.jobs
  for select to authenticated using (true);

-- ---------------------------------------------------------------- new-user bootstrap

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do nothing;

  insert into public.scoring_weights (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  -- Default keyless sources so a new account ingests real listings immediately.
  -- Board slugs verified to respond 200 on 2026-08-01; ATS boards come and go,
  -- so re-check these if a new account reports source errors.
  insert into public.job_sources (user_id, name, type, config) values
    (new.id, 'Remotive',            'remotive',   '{"query": ""}'::jsonb),
    (new.id, 'RemoteOK',            'remoteok',   '{}'::jsonb),
    (new.id, 'Vercel (Greenhouse)', 'greenhouse', '{"board_token": "vercel"}'::jsonb),
    (new.id, 'Palantir (Lever)',    'lever',      '{"company": "palantir"}'::jsonb),
    (new.id, 'Ramp (Ashby)',        'ashby',      '{"board_name": "ramp", "company_name": "Ramp"}'::jsonb);

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- updated_at

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_touch    before update on public.profiles
  for each row execute function public.touch_updated_at();
create trigger job_sources_touch before update on public.job_sources
  for each row execute function public.touch_updated_at();

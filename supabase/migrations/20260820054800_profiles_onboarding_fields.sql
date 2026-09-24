-- Profile fields the rebuilt onboarding flow captures.
--
-- Salary: the design draws a hard line between two controls that the old
-- single `min_salary` field conflated —
--   * target — RANKS the list, can never hide a job (the slider)
--   * floor  — genuinely FILTERS (the opt-in checkbox, deliberately lighter)
-- `min_salary` already behaves as a target: features.ts scores it as a ratio
-- and nothing filters on it, so it keeps that job and only the floor is new.
alter table public.profiles
  add column if not exists salary_floor         integer,
  add column if not exists salary_floor_enabled boolean not null default false,

  -- Where the user is in their search. Drives what the home screen does; it
  -- never changes which jobs match.
  add column if not exists intent text,

  -- What to do with the ~40% of the index that posts no salary. Only 'hide'
  -- filters; 'flag' and 'lower' affect presentation and ranking.
  add column if not exists unlisted_pay text not null default 'flag',

  -- Values that came from the parsed résumé rather than being typed. Drives
  -- the ✦ marker on confirmation chips ("pulled from your résumé"), which the
  -- handoff requires stay legible. Stored as the literal chip values so it
  -- spans titles, seniority and locations without three parallel columns.
  add column if not exists resume_sourced text[] not null default '{}',

  -- Which screen to resume on. Every answer persists immediately, so a user
  -- who drops out mid-flow returns where they left off.
  add column if not exists onboarding_step smallint not null default 1;

alter table public.profiles
  drop constraint if exists profiles_intent_check;
alter table public.profiles
  add constraint profiles_intent_check
  check (intent is null or intent in ('looking', 'applying', 'interviewing', 'urgent'));

alter table public.profiles
  drop constraint if exists profiles_unlisted_pay_check;
alter table public.profiles
  add constraint profiles_unlisted_pay_check
  check (unlisted_pay in ('flag', 'lower', 'hide'));

alter table public.profiles
  drop constraint if exists profiles_salary_floor_check;
alter table public.profiles
  add constraint profiles_salary_floor_check
  check (salary_floor is null or (salary_floor >= 0 and salary_floor <= 1000000));

alter table public.profiles
  drop constraint if exists profiles_onboarding_step_check;
alter table public.profiles
  add constraint profiles_onboarding_step_check
  check (onboarding_step between 1 and 7);

comment on column public.profiles.salary_floor is
  'Hard filter in dollars — rules jobs out. Distinct from min_salary, which only ranks.';
comment on column public.profiles.resume_sourced is
  'Chip values extracted from the résumé; renders the ✦ provenance marker.';

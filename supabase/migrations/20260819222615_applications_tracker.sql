-- Application Tracker v1 (docs/STRUCTURE-BUILD-SPEC.md §8). A dedicated,
-- mutable pipeline table -- kept separate from `decisions` (the append-only
-- learning log) so pipeline state never pollutes the signal the matcher trains
-- on. Auto-seeded from save/apply decisions; the board reads this joined to
-- jobs + job_matches for title/company/score.

-- Declared in pipeline order ON PURPOSE: Postgres compares enums by declaration
-- order, so `stage < 'applied'` yields advance-only auto-seeding for free (a
-- re-save can never drag an Interview card back to Saved).
create type public.application_stage as enum (
  'saved', 'applied', 'interview', 'offer', 'closed'
);

create table public.applications (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  job_id           uuid references public.jobs (id) on delete cascade,
  stage            public.application_stage not null default 'saved',
  next_action_date date,
  next_action_note text,
  notes            text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- One card per (user, feed job). job_id is nullable for the future external
  -- case; NULLs are distinct in a unique constraint, which is the intended
  -- behavior there (each external add is its own row).
  unique (user_id, job_id)
);

create index applications_user_stage_idx on public.applications (user_id, stage);

alter table public.applications enable row level security;

create policy "own applications" on public.applications
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create trigger applications_touch before update on public.applications
  for each row execute function public.touch_updated_at();

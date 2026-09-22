-- Interview Coach tables: practice sessions, an append-only turn transcript, and
-- the cross-job story bank. All per-user and RLS-protected, modeled on the
-- applications table (mutable) and the decisions log (append-only). This
-- migration touches no existing table and nothing under src/lib/matching/.
--
-- coach_turns is append-only: it gets select and insert policies only, no update
-- and no delete, so a written turn is immutable. The turn engine classifies an
-- answer before the row is inserted, so classification is set at insert time and
-- never patched in afterward.

-- ---------------------------------------------------------------- coach_sessions
create table public.coach_sessions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  -- job_id and application_id are set null rather than cascade on delete: a
  -- pruned global job or a removed tracker card must never destroy the user's
  -- practice history.
  job_id         uuid references public.jobs (id) on delete set null,
  application_id uuid references public.applications (id) on delete set null,
  mode           text not null check (mode in ('text', 'voice')),
  kind           text not null default 'session' check (kind in ('session', 'drill')),
  status         text not null default 'active' check (status in ('active', 'completed', 'abandoned')),
  plan           jsonb not null default '{}'::jsonb check (pg_column_size(plan) <= 65536),
  feedback       jsonb check (feedback is null or pg_column_size(feedback) <= 65536),
  turn_count     int not null default 0,
  started_at     timestamptz not null default now(),
  completed_at   timestamptz,
  created_at     timestamptz not null default now()
);

create index coach_sessions_user_created_idx on public.coach_sessions (user_id, created_at desc);

alter table public.coach_sessions enable row level security;

-- Own rows only: select, insert, update. No delete (a session is history).
create policy "own coach_sessions select" on public.coach_sessions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "own coach_sessions insert" on public.coach_sessions
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own coach_sessions update" on public.coach_sessions
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- coach_turns
create table public.coach_turns (
  id             uuid primary key default gen_random_uuid(),
  session_id     uuid not null references public.coach_sessions (id) on delete cascade,
  user_id        uuid not null references auth.users (id) on delete cascade,
  idx            int not null,
  role           text not null check (role in ('interviewer', 'candidate')),
  kind           text not null check (kind in ('question', 'followup', 'answer', 'retry', 'pause')),
  question_id    text,                                   -- id from plan.questions
  text           text not null check (char_length(text) <= 8000),
  duration_ms    int,
  latency_ms     int,                                    -- server round trip for candidate turns
  classification jsonb,                                  -- turn engine output, see step 6
  created_at     timestamptz not null default now(),
  unique (session_id, idx)                               -- also provides the (session_id, idx) index
);

alter table public.coach_turns enable row level security;

-- Append-only: select and insert only. No update or delete policy, so the
-- transcript can never be rewritten (mirrors the intent of decisions).
create policy "own coach_turns select" on public.coach_turns
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "own coach_turns insert" on public.coach_turns
  for insert to authenticated with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------- coach_stories
create table public.coach_stories (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  title          text not null check (char_length(title) <= 120),
  body           text not null check (char_length(body) <= 4000),
  competency     text,
  tags           text[] not null default '{}',
  source_turn_id uuid references public.coach_turns (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index coach_stories_user_created_idx on public.coach_stories (user_id, created_at desc);

alter table public.coach_stories enable row level security;

-- Own rows only, all operations including delete (a user can prune their bank).
create policy "own coach_stories" on public.coach_stories
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create trigger coach_stories_touch before update on public.coach_stories
  for each row execute function public.touch_updated_at();

-- Phase 0 cost fix: a hard per-user daily ceiling on Claude match-scoring
-- calls, so one account (buggy client, someone mashing "run ingestion now")
-- can't run up the bill. `claim_llm_calls` is the only writer: it atomically
-- reserves up to p_count calls against today's remaining budget and returns
-- how many were actually granted, so the caller only spends what it's given.

create table public.llm_usage (
  user_id    uuid    not null references auth.users (id) on delete cascade,
  day        date    not null default current_date,
  calls      integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.llm_usage enable row level security;

-- Read-only for the owning user (visibility only — writes go through the
-- SECURITY DEFINER function below, called by the service-role ingestion path).
create policy "own llm_usage" on public.llm_usage
  for select to authenticated using ((select auth.uid()) = user_id);

create or replace function public.claim_llm_calls(
  p_user_id uuid,
  p_count   integer,
  p_cap     integer
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_calls integer;
  granted       integer;
begin
  insert into public.llm_usage (user_id, day, calls)
  values (p_user_id, current_date, 0)
  on conflict (user_id, day) do nothing;

  select calls into current_calls
    from public.llm_usage
   where user_id = p_user_id and day = current_date
     for update;

  granted := greatest(0, least(p_count, p_cap - current_calls));

  if granted > 0 then
    update public.llm_usage
       set calls = calls + granted, updated_at = now()
     where user_id = p_user_id and day = current_date;
  end if;

  return granted;
end;
$$;

-- Same reasoning as 20260801000300_lock_down_trigger_functions.sql: a
-- SECURITY DEFINER function in `public` is otherwise reachable at
-- /rest/v1/rpc/claim_llm_calls by anon/authenticated. Only the service-role
-- ingestion path should ever call this.
revoke execute on function public.claim_llm_calls(uuid, integer, integer)
  from public, anon, authenticated;

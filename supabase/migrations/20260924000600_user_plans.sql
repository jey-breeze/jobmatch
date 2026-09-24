-- Per-user plans (extension build plan, Step 2.1).
--
-- Until now every account was on the one hardcoded 'beta' plan. Extension
-- tailoring is for Pro and lifetime accounts, so the server needs each user's
-- plan. No row means beta, so every existing account is unchanged.
--
-- Its own table, not a column on profiles: users update their own profiles row
-- (Settings), so a plan column there would be theirs to set unless every other
-- column were re-granted one by one. Here users can only read their own row;
-- only the service role writes (an admin grant for now; billing later). The
-- note records why a plan was granted.

create table public.user_plans (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  plan       text not null check (plan in ('beta', 'pro', 'lifetime')),
  granted_at timestamptz not null default now(),
  note       text check (note is null or char_length(note) <= 200)
);

alter table public.user_plans enable row level security;

-- Read own row only. No insert, update or delete policy: a plan is granted,
-- never self-assigned.
create policy "own user_plans select" on public.user_plans
  for select to authenticated using ((select auth.uid()) = user_id);

revoke insert, update, delete on public.user_plans from anon, authenticated;

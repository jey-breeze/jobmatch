-- Network section v1: a networking contacts CRM (docs/STRUCTURE-BUILD-SPEC.md
-- §3.3). Per-user, RLS-owned. `company` is free text for now -- a formal FK to
-- `companies` and an `interactions` log are deferred to a follow-up, along with
-- linking contacts to applications.
create table public.contacts (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  name       text not null,
  company    text,
  role       text,
  email      text,
  linkedin   text,
  notes      text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index contacts_user_idx on public.contacts (user_id, created_at desc);

alter table public.contacts enable row level security;

create policy "own contacts" on public.contacts
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create trigger contacts_touch before update on public.contacts
  for each row execute function public.touch_updated_at();

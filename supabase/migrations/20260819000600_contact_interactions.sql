-- Network v2: a touchpoint log per contact (docs/STRUCTURE-BUILD-SPEC.md §3.3).
-- Append-style entries (add/delete, no edit) recording when you last talked to
-- someone and about what. `kind` is TEXT (preset picklist + free text, like the
-- contact status/goal fields). Scoped by user_id for RLS; contact_id cascades
-- so deleting a contact clears its history.
create table public.contact_interactions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  contact_id  uuid not null references public.contacts (id) on delete cascade,
  kind        text,
  occurred_on date not null default current_date,
  note        text,
  created_at  timestamptz not null default now()
);

create index contact_interactions_contact_idx
  on public.contact_interactions (contact_id, occurred_on desc);

alter table public.contact_interactions enable row level security;

create policy "own contact_interactions" on public.contact_interactions
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

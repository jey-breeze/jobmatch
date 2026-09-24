-- Stage history for tracker cards.
--
-- `applications` records only the CURRENT stage plus created_at/updated_at, and
-- the `applications_touch` trigger bumps updated_at on any edit — so editing a
-- note reset the ageing clock. The tracker board is a set of ageing timers
-- ("how old is this, and what happens next"), which made that the one number
-- on the screen that could not be trusted.
--
-- Written by a trigger rather than by the callers. Two code paths move a card
-- today — the tracker's stage picker and the feed's save/apply seeding — and
-- both issue a plain UPDATE that never reads the previous stage. A trigger has
-- OLD and NEW for free, covers both paths and any future one, and cannot be
-- forgotten by a new caller.
create table if not exists public.application_events (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  application_id uuid not null references public.applications (id) on delete cascade,
  -- Null on the first event: the card had no previous stage.
  from_stage     public.application_stage,
  to_stage       public.application_stage not null,
  -- Recorded with now(). It became clock_timestamp() by hand soon after, and
  -- 20260924235222_record_hand_applied_changes restates that change.
  changed_at     timestamptz not null default now()
);

-- The read is always "newest event for this card", so the index is ordered to
-- serve it directly.
create index if not exists application_events_card_idx
  on public.application_events (user_id, application_id, changed_at desc);

alter table public.application_events enable row level security;

-- Read-only to users. Nothing but the trigger writes here, so the log cannot
-- be edited or back-dated from the client — the same append-only guarantee
-- `decisions` relies on, enforced by withholding the grant rather than by
-- convention.
drop policy if exists "own application events" on public.application_events;
create policy "own application events" on public.application_events
  for select to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.log_application_stage_event()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.application_events (user_id, application_id, from_stage, to_stage)
    values (new.user_id, new.id, null, new.stage);
  elsif new.stage is distinct from old.stage then
    insert into public.application_events (user_id, application_id, from_stage, to_stage)
    values (new.user_id, new.id, old.stage, new.stage);
  end if;
  return new;
end;
$$;

-- `update of stage` keeps the trigger off note-only edits entirely, and the
-- `is distinct from` guard covers an UPDATE that names the column but does not
-- change it. Between them, ageing survives editing a note — which is the whole
-- point of the table.
drop trigger if exists applications_stage_event on public.applications;
create trigger applications_stage_event
  after insert or update of stage on public.applications
  for each row execute function public.log_application_stage_event();

-- Backfill, run by hand after this migration and not part of it. It seeded a
-- 'saved' event at each existing card's created_at, and a 'saved' -> 'applied'
-- event at the first 'applied' decision where one existed. It deliberately did
-- not use updated_at: every existing card had been bulk touched inside one
-- 40-second window, so that column recorded a batch operation rather than any
-- stage change. A fresh database has no cards, so a rebuild needs nothing here.

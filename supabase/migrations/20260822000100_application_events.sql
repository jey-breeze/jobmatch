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
  -- clock_timestamp(), not now(): now() is transaction time, so two stage
  -- changes in one transaction would share a timestamp and "the newest event"
  -- would be ambiguous. Caught by the trigger test doing exactly that.
  changed_at     timestamptz not null default clock_timestamp()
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

-- Backfill, seeding only what is actually knowable.
--
-- Deliberately NOT derived from updated_at: all six existing cards were bulk
-- touched inside one 40-second window, so it records a batch operation rather
-- than any stage change. Using it would date cards created two days earlier to
-- minutes ago, which is worse than admitting the age is unknown.
--
-- So a card whose current stage has no event shows no age until it next moves,
-- and the read path returns null rather than inventing one.
insert into public.application_events (user_id, application_id, from_stage, to_stage, changed_at)
select a.user_id, a.id, null, 'saved'::public.application_stage, a.created_at
from public.applications a
where not exists (
  select 1 from public.application_events e where e.application_id = a.id
);

-- Applying is the one later transition with a real timestamp — `decisions` is
-- append-only and has recorded it all along. These can pre-date the card,
-- because decision logging predates tracker seeding.
insert into public.application_events (user_id, application_id, from_stage, to_stage, changed_at)
select a.user_id, a.id, 'saved'::public.application_stage, 'applied'::public.application_stage, d.applied_at
from public.applications a
join lateral (
  select min(created_at) as applied_at from public.decisions d
   where d.user_id = a.user_id and d.job_id = a.job_id and d.action = 'applied'
) d on d.applied_at is not null
where not exists (
  select 1 from public.application_events e
   where e.application_id = a.id and e.to_stage = 'applied'
);

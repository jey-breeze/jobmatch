-- Product analytics for actions that leave no other trace.
--
-- Weave already keeps four append-only logs — `decisions`, `application_events`,
-- `contact_interactions`, `llm_usage` — and this table deliberately does not
-- duplicate any of them. It exists for the sessions where somebody looked and
-- did nothing, which is the behaviour every other signal misses.
--
-- The vocabulary below mirrors `src/lib/analytics/events.ts`, which is the
-- source of truth. Both change together; a name added in TypeScript without a
-- migration fails loudly at insert rather than writing an unqueryable metric.
create table public.events (
  id          bigint generated always as identity primary key,
  user_id     uuid references auth.users(id) on delete cascade,
  -- Reserved for stitching pre-signup activity to an account later. Anonymous
  -- writes are NOT accepted yet: signup is open, so an unauthenticated insert
  -- path is an unmetered write endpoint. The column costs nothing empty.
  anon_id     uuid,
  session_id  uuid not null,
  name        text not null,
  props       jsonb not null default '{}'::jsonb,
  -- clock_timestamp(), not now(): now() is fixed for a transaction, so two
  -- events written in one request would share a timestamp and their order
  -- would be unrecoverable. `application_events` was bitten by exactly this.
  occurred_at timestamptz not null default clock_timestamp(),

  constraint events_attributable check (user_id is not null or anon_id is not null),
  -- A hard ceiling on props. This is the table most likely to become a dumping
  -- ground, and at 90 days of retention against a 500MB database every byte is
  -- spent 90 times.
  constraint events_props_small check (pg_column_size(props) <= 2048),
  constraint events_name_known check (name in (
    'session_started','signed_up','signed_in','signed_out',
    'onboarding_step_viewed','onboarding_step_completed','onboarding_completed',
    'resume_uploaded','resume_parse_failed','resume_profile_edited',
    'feed_viewed','feed_filtered','feed_paged','card_opened',
    'card_closed_without_decision','job_url_opened','feed_refreshed',
    'home_viewed','home_queue_started','needs_you_item_actioned',
    'tracker_viewed','network_viewed','settings_viewed'
  ))
);

comment on table public.events is
  'Append-only product analytics. Source of truth for the vocabulary is src/lib/analytics/events.ts. Never store job text, resume text, emails, full URLs or IPs in props.';

-- The health view reads one user over a window.
create index events_user_time_idx on public.events (user_id, occurred_at desc);
-- Funnels read one event name over a window.
create index events_name_time_idx on public.events (name, occurred_at desc);

alter table public.events enable row level security;

-- Insert and read your own. No update and no delete policy at all, so the
-- table is append-only for users the same way `decisions` is; retention runs
-- as the service role, which bypasses RLS.
create policy "insert own events" on public.events
  for insert to authenticated
  with check (auth.uid() = user_id);

create policy "read own events" on public.events
  for select to authenticated
  using (auth.uid() = user_id);

-- Retention ships with the table rather than after it. Sized at ~250 bytes a
-- row, a session is 30-50 events, so 1,000 users at three sessions a week is
-- roughly 125MB a month — more than the headroom this database has. Ninety
-- days of raw events is the ceiling; roll-ups outlive them.
create or replace function public.delete_expired_events(p_retention_days integer default 90)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  removed integer;
begin
  delete from public.events
   where occurred_at < now() - make_interval(days => p_retention_days);
  get diagnostics removed = row_count;
  return removed;
end;
$function$;

revoke all on function public.delete_expired_events(integer) from public;
grant execute on function public.delete_expired_events(integer) to service_role;

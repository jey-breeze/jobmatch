-- Closes at most p_batch stale open jobs per call, in a single statement.
--
-- The prior approaches each failed one way: a single unbounded UPDATE hit the
-- 8s PostgREST statement_timeout after index bloat, and a client-side
-- select-then-update-by-id put 2000 UUIDs in the request URL and got a 400.
-- Bounding the work in SQL fixes both: the ids never leave the database, and
-- each statement closes a fixed page so its cost is independent of table bloat.
-- The worker loops on this until it returns < p_batch.
create or replace function public.reconcile_open_jobs_batch(
  p_stale_days integer,
  p_batch integer
)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  closed_count integer;
begin
  with victims as (
    select id
      from public.jobs
     where is_open = true
       and last_seen_at is not null
       and last_seen_at < now() - make_interval(days => p_stale_days)
     order by last_seen_at
     limit p_batch
     -- skip_locked so a row another statement is touching is left for the next
     -- pass rather than blocking this one; single-writer today, cheap insurance.
     for update skip locked
  ),
  updated as (
    update public.jobs j
       set is_open = false
      from victims v
     where j.id = v.id
    returning 1
  )
  select count(*) into closed_count from updated;

  return coalesce(closed_count, 0);
end;
$function$;

revoke all on function public.reconcile_open_jobs_batch(integer, integer) from public;
grant execute on function public.reconcile_open_jobs_batch(integer, integer) to service_role;

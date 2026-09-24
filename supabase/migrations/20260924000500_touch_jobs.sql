-- Keep live jobs open (the stale-jobs fix, 2026-09-23).
--
-- Adapters used to skip postings older than their source's last run, so after
-- a board's first run its existing jobs were never reported again and
-- reconcile_open_jobs_batch closed them 5 days later, while they were still
-- live. Adapters now report every posting a board lists. The runner inserts
-- the newest up to its per-source cap through ingest_jobs (which refreshes
-- rows it already has), and marks the rest seen here. Nothing is inserted, so
-- the cap still bounds how fast the table grows.
--
-- Captured rows (source_type 'extension') are left alone: a feed replaces a
-- capture through ingest_jobs, with its own data, not by touching it.

create or replace function public.touch_jobs(p_fingerprints text[])
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  touched integer;
begin
  update public.jobs
     set last_seen_at = now(),
         is_open      = true
   where fingerprint = any(p_fingerprints)
     and source_type <> 'extension';
  get diagnostics touched = row_count;
  return touched;
end;
$function$;

revoke all on function public.touch_jobs(text[]) from public, anon, authenticated;
grant execute on function public.touch_jobs(text[]) to service_role;

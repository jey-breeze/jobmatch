-- Picking jobs to score runs in 0.6 s when the title index and the job rows
-- are cached, but 6 to 7 s straight after an ingest run has pushed them out
-- of the small instance's memory, against PostgREST's 8 s limit. Measured
-- 2026-10-08; it timed out 7 times in the 07:00 cron that morning and on
-- Refresh feed. 20 s turns a cold read into a slow one instead of an error.
--
-- PostgREST applies a function's own statement_timeout before calling it
-- (checked live with a throwaway function: 10 s of work finished with the
-- setting and was cancelled at 8 s without it). Every caller uses the
-- service-role client; grants are unchanged and restated below.
alter function public.unscored_jobs_for_user(uuid, text[], integer) set statement_timeout = '20s';

revoke all on function public.unscored_jobs_for_user(uuid, text[], integer) from public, anon, authenticated;
grant execute on function public.unscored_jobs_for_user(uuid, text[], integer) to service_role;

notify pgrst, 'reload schema';

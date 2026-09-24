-- New-job scoring picks its jobs here, inside the database.
--
-- scoreNewJobsForUser used to read every job_matches row for the user and then
-- the newest limit + that many jobs, both through PostgREST, which returns at
-- most 1,000 rows a request. Past 1,000 matches both reads were cut short, so
-- the "not scored yet" check missed jobs the user already had and the run spent
-- its daily slots re-scoring them; feeds stopped filling (3 of 4 users were
-- past 1,000 on 2026-09-24, the most at 2,919). Here the anti-join runs in SQL
-- and only the chosen jobs travel.
--
-- p_title_terms: the user's target titles, already cleaned by titleTerms() in
-- src/lib/matching/score.ts (letters, digits, spaces, & and - only, so no
-- LIKE wildcards). Empty or null means no title preference: newest first.
-- Captured jobs ('extension') are private to whoever captured them and never
-- scored here. Service role only: every caller runs ingestion or scoring with
-- the service client, scoped to one user id.

create or replace function public.unscored_jobs_for_user(
  p_user_id     uuid,
  p_title_terms text[],
  p_limit       integer
)
 returns setof public.jobs
 language sql
 stable
 set search_path to ''
as $function$
  select j.*
    from public.jobs j
   where j.is_open
     and j.source_type <> 'extension'
     and (
       coalesce(cardinality(p_title_terms), 0) = 0
       or exists (select 1 from unnest(p_title_terms) as t(term) where j.title ilike '%' || t.term || '%')
     )
     and not exists (
       select 1 from public.job_matches m where m.user_id = p_user_id and m.job_id = j.id
     )
   order by j.posted_at desc nulls last
   limit least(greatest(coalesce(p_limit, 0), 0), 1000)
$function$;

revoke all on function public.unscored_jobs_for_user(uuid, text[], integer) from public, anon, authenticated;
grant execute on function public.unscored_jobs_for_user(uuid, text[], integer) to service_role;

-- Pick a user's unscored jobs through the title index.
--
-- The first version walked every open job newest first and tested each title
-- against the user's target titles until it had p_limit unscored ones. That
-- walk passes every job already scored for them, so it grows with each day's
-- scoring: on 2026-09-26 the 07:00 cron timed out (PostgREST's 8 seconds) for
-- 3 of 4 users, 11.8 s measured cold for one of them.
--
-- Now each title term is its own ILIKE, OR'd together, so the pg_trgm index
-- (jobs_title_trgm_idx) finds the matching jobs first; only those are checked
-- against job_matches and sorted. The cost follows how many jobs match the
-- titles, not how many the user has scored. Same rows as before for every
-- user (checked side by side); 2.0 s against 8.7 s cold for the slowest.
--
-- Terms arrive cleaned by titleTerms() (letters, digits, spaces, & and -) and
-- each is quoted with %L, so nothing in them can change the query. With no
-- terms it keeps the plain newest-first path.

create or replace function public.unscored_jobs_for_user(p_user_id uuid, p_title_terms text[], p_limit integer)
 returns setof public.jobs
 language plpgsql
 stable
 set search_path to ''
as $fn$
declare
  lim integer := least(greatest(coalesce(p_limit, 0), 0), 1000);
  title_clause text;
begin
  select string_agg(format('j.title ilike %L', '%' || t || '%'), ' or ')
    into title_clause
    from unnest(coalesce(p_title_terms, '{}'::text[])) as t
   where length(trim(t)) > 0;

  if title_clause is null then
    return query
      select j.* from public.jobs j
       where j.is_open and j.source_type <> 'extension'
         and not exists (select 1 from public.job_matches m where m.user_id = p_user_id and m.job_id = j.id)
       order by j.posted_at desc nulls last
       limit lim;
    return;
  end if;

  -- Materialized so the planner uses the title index for the match first,
  -- rather than walking posted_at order and filtering.
  return query execute format($q$
    with matching as materialized (
      select j.id, j.posted_at from public.jobs j
       where j.is_open and j.source_type <> 'extension' and (%s)
    )
    select j.* from matching c
      join public.jobs j on j.id = c.id
     where not exists (select 1 from public.job_matches m where m.user_id = $1 and m.job_id = c.id)
     order by c.posted_at desc nulls last
     limit $2
  $q$, title_clause) using p_user_id, lim;
end
$fn$;

revoke all on function public.unscored_jobs_for_user(uuid, text[], integer) from public, anon, authenticated;
grant execute on function public.unscored_jobs_for_user(uuid, text[], integer) to service_role;

notify pgrst, 'reload schema';

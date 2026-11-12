-- Pick a user's unscored jobs by the WORDS of their target titles, not the
-- whole phrase.
--
-- unscored_jobs_for_user searches each title as one phrase, so a title no job
-- uses word for word ("Commercial Real Estate Manager") found nothing and the
-- account was scored on nothing, every night. This is the wider search the
-- scoring run falls back to (src/lib/matching/title-tiers.ts).
--
-- p_word_groups: each element is words separated by spaces. A job matches a
--   group when its title contains every word of it, each from the start of a
--   word, in any order; it matches when it matches any group. A two-letter
--   word (AI, HR, IT) must be the whole word, or "AI" would find "Aircraft".
-- p_rank_words: the account's field words. Jobs whose titles hold more of them
--   come first, then the newest.
-- p_exclude: jobs this run already picked, so a wider tier brings new ones.
--
-- Every word is cut to lowercase letters and digits here as well as in the
-- app, and quoted with %L, so nothing in it can change the query. A group
-- needs one word of three or more letters, so the pg_trgm index
-- (jobs_title_trgm_idx) can narrow it; without one it is dropped. Measured on
-- live: three pairs over every open job in 133 ms.

create or replace function public.unscored_jobs_matching_words(
  p_user_id uuid,
  p_word_groups text[],
  p_rank_words text[],
  p_exclude uuid[],
  p_limit integer
)
 returns setof public.jobs
 language plpgsql
 stable
 set search_path to ''
 set statement_timeout to '20s'
as $fn$
declare
  lim integer := least(greatest(coalesce(p_limit, 0), 0), 1000);
  group_clause text;
  rank_expr text;
begin
  select string_agg(gc, ' or ')
    into group_clause
    from (
      select '(' || string_agg(
               format('j.title ~* %L', '\m' || w || case when length(w) < 3 then '\M' else '' end),
               ' and ') || ')' as gc
        from unnest(coalesce(p_word_groups, '{}'::text[])) with ordinality as g(grp, gi)
        cross join lateral (
          select regexp_replace(x, '[^a-z0-9]', '', 'g') as w
            from regexp_split_to_table(lower(g.grp), '\s+') as x
        ) words
       where length(w) > 0
       group by gi
      having max(length(w)) >= 3
    ) groups;

  if group_clause is null or lim = 0 then
    return;
  end if;

  -- With no rank words, a constant that isn't a bare number: "order by (0)"
  -- would mean "by column 0" and fail.
  select coalesce(string_agg(format('(c.title ~* %L)::int', '\m' || w), ' + '), 'false::int')
    into rank_expr
    from (
      select distinct regexp_replace(lower(r), '[^a-z0-9]', '', 'g') as w
        from unnest(coalesce(p_rank_words, '{}'::text[])) as r
    ) rw
   where length(w) >= 3;

  -- Materialized so the planner uses the title index for the match first,
  -- rather than walking posted_at order and filtering.
  return query execute format($q$
    with matching as materialized (
      select j.id, j.posted_at, j.title from public.jobs j
       where j.is_open and j.source_type <> 'extension' and (%s)
    )
    select j.* from matching c
      join public.jobs j on j.id = c.id
     where not exists (select 1 from public.job_matches m where m.user_id = $1 and m.job_id = c.id)
       and not (c.id = any($3))
     order by (%s) desc, c.posted_at desc nulls last
     limit $2
  $q$, group_clause, rank_expr) using p_user_id, lim, coalesce(p_exclude, '{}'::uuid[]);
end
$fn$;

revoke all on function public.unscored_jobs_matching_words(uuid, text[], text[], uuid[], integer) from public, anon, authenticated;
grant execute on function public.unscored_jobs_matching_words(uuid, text[], text[], uuid[], integer) to service_role;

notify pgrst, 'reload schema';

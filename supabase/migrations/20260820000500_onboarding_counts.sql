-- Live match counts for the onboarding panel.
--
-- The panel updates on every input (debounced ~250ms), so these counts have to
-- be fast over ~104k rows. That rules out the obvious set-based form:
--
--   where exists (select 1 from unnest(p_titles) t where title ilike '%'||t||'%')
--
-- measured at 4432ms — a Parallel Seq Scan, because the LIKE pattern isn't a
-- literal and the planner therefore can't use the trigram index at all. The
-- same predicate written as OR'd literal patterns is a Bitmap Index Scan at
-- ~14ms, so the title clause is built as dynamic SQL.
--
-- Every interpolated value goes through quote_literal (%L), so a title
-- containing quotes, commas or parens is data, never syntax. Nothing is
-- concatenated raw.
--
-- SECURITY INVOKER (the default) on purpose: this only reads `jobs`, which
-- authenticated users may already read under RLS. A definer function here
-- would add a privilege surface for no benefit.
create or replace function public.onboarding_counts(
  p_titles        text[]  default '{}',
  p_seniority     text[]  default '{}',
  p_remote        text[]  default '{}',
  p_dealbreakers  text[]  default '{}',
  p_floor         integer default null,
  p_hide_unlisted boolean default false,
  p_target        integer default null
)
returns table (
  total     bigint,
  remote    bigint,
  disclosed bigint,
  unlisted  bigint,
  strong    bigint,
  at_target bigint
)
language plpgsql
stable
set search_path to ''
as $function$
declare
  title_clause     text := 'true';
  seniority_clause text := 'true';
  remote_clause    text := 'true';
  sql              text;
begin
  -- Title: OR'd literal ILIKE patterns so the trigram index is usable.
  -- No titles yet means nothing has been narrowed, so everything is in scope.
  if coalesce(array_length(p_titles, 1), 0) > 0 then
    select string_agg(format('j.title ilike %L', '%' || t || '%'), ' or ')
      into title_clause
      from unnest(p_titles) as t
     where length(trim(t)) > 0;
    title_clause := coalesce('(' || title_clause || ')', 'true');
  end if;

  -- "Strong" additionally requires the level to read in the title.
  if coalesce(array_length(p_seniority, 1), 0) > 0 then
    select string_agg(format('j.title ilike %L', '%' || s || '%'), ' or ')
      into seniority_clause
      from unnest(p_seniority) as s
     where length(trim(s)) > 0;
    seniority_clause := coalesce('(' || seniority_clause || ')', 'true');
  end if;

  if coalesce(array_length(p_remote, 1), 0) > 0 then
    remote_clause := format('j.remote_mode::text = any(%L)', p_remote);
  end if;

  sql := format($q$
    select
      count(*)                                                        as total,
      count(*) filter (where j.remote_mode = 'remote')                as remote,
      count(j.salary_max)                                             as disclosed,
      count(*) filter (where j.salary_max is null)                    as unlisted,
      count(*) filter (where %s)                                      as strong,
      count(*) filter (where %s)                                      as at_target
    from public.jobs j
    where j.is_open
      and %s
      -- Deal-breakers rule a job out entirely, unlike salary which only ranks.
      and (%L::text[] = '{}' or not (j.dealbreaker_flags && %L::text[]))
      -- The hard floor is the ONLY pay control that filters. A job that posts
      -- no salary is never cut by it — it can't clear a bar it never states.
      and (%s is null or j.salary_max is null or j.salary_max >= %s)
      and (%L::boolean is false or j.salary_max is not null)
  $q$,
    seniority_clause,
    case when p_target is null then 'false'
         else format('j.salary_max >= %s', p_target) end,
    title_clause,
    p_dealbreakers, p_dealbreakers,
    coalesce(p_floor::text, 'null'), coalesce(p_floor::text, 'null'),
    p_hide_unlisted
  );

  return query execute sql;
end;
$function$;

revoke execute on function public.onboarding_counts(text[], text[], text[], text[], integer, boolean, integer) from public;
grant execute on function public.onboarding_counts(text[], text[], text[], text[], integer, boolean, integer) to authenticated, service_role;

comment on function public.onboarding_counts is
  'Live match counts for the onboarding panel. Title predicate is built as OR''d literal ILIKE patterns so the pg_trgm GIN index applies; every interpolation is quote_literal''d.';

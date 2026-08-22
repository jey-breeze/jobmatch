-- Two dead things.
--
-- 1. `onboarding_counts.strong`. The onboarding panel computes strong fits in
--    TypeScript with the real scorer and ignores this column. Two answers to
--    one question is how they drift, and the SQL one cannot stay in step with
--    a weighted feature model it cannot see.
--
-- 2. `jobs_posted_at_idx`. Every query that orders `jobs` by posted_at also
--    filters `is_open = true`, so the partial `jobs_open_posted_idx` serves
--    them all. The two were byte-identical (1632 kB each) because no job is
--    closed yet — which is exactly why it was easy to miss.
--
-- Changing the RPC's return type needs a DROP first. Both statements run in
-- one transaction, so the function is never absent.
drop index if exists public.jobs_posted_at_idx;

drop function if exists public.onboarding_counts(
  text[], text[], text[], text[], integer, boolean, integer, text[]
);

create function public.onboarding_counts(
  p_titles        text[] default '{}',
  p_locations     text[] default '{}',
  p_remote        text[] default '{}',
  p_dealbreakers  text[] default '{}',
  p_floor         integer default null,
  p_hide_unlisted boolean default false,
  p_target        integer default null,
  p_seniority     text[] default '{}'
)
returns table (
  total bigint, remote bigint, disclosed bigint, unlisted bigint, at_target bigint
)
language plpgsql
stable
set search_path to ''
as $function$
declare
  title_clause  text := 'true';
  place_clause  text;
  where_place   text := 'true';
  sql           text;
begin
  if coalesce(array_length(p_titles, 1), 0) > 0 then
    select string_agg(format('j.title ilike %L', '%' || t || '%'), ' or ')
      into title_clause
      from unnest(p_titles) as t
     where length(trim(t)) > 0;
    title_clause := coalesce('(' || title_clause || ')', 'true');
  end if;

  if coalesce(array_length(p_locations, 1), 0) > 0 then
    select string_agg(format('j.location ilike %L', '%' || l || '%'), ' or ')
      into place_clause
      from unnest(p_locations) as l
     where length(trim(l)) > 0
       and lower(trim(l)) <> 'anywhere in the us';
  end if;

  if place_clause is not null and place_clause <> '' then
    where_place := format('(j.remote_mode = ''remote'' or %s)', place_clause);
  end if;

  sql := format($q$
    select
      count(*)                                                        as total,
      count(*) filter (where j.remote_mode = 'remote')                as remote,
      count(j.salary_max)                                             as disclosed,
      count(*) filter (where j.salary_max is null)                    as unlisted,
      count(*) filter (where %s)                                      as at_target
    from public.jobs j
    where j.is_open
      and %s
      and %s
      and (%L::text[] = '{}' or not (j.dealbreaker_flags && %L::text[]))
      and (%s is null or j.salary_max is null or j.salary_max >= %s)
      and (%L::boolean is false or j.salary_max is not null)
      and (%L::text[] = '{}' or j.remote_mode is null or j.remote_mode::text = any(%L::text[]))
  $q$,
    case when p_target is null then 'false'
         else format('j.salary_max >= %s', p_target) end,
    title_clause,
    where_place,
    p_dealbreakers, p_dealbreakers,
    coalesce(p_floor::text, 'null'), coalesce(p_floor::text, 'null'),
    p_hide_unlisted,
    p_remote, p_remote
  );

  return query execute sql;
end;
$function$;

-- Salary repair for rows the Ashby interval bug produced. Figures at or below
-- 5 are not a wage at any interval — a parse artefact, and an absent salary
-- beats a fictional one. Figures from 6 to 200 labelled yearly are hourly
-- rates that lost their interval; stored values are annualized, so the rate is
-- multiplied up to match.
update public.jobs
   set salary_min = null, salary_max = null
 where salary_period = 'year' and salary_max is not null and salary_max <= 5;

update public.jobs
   set salary_min = case when salary_min is not null then salary_min * 2080 else null end,
       salary_max = salary_max * 2080,
       salary_period = 'hour'
 where salary_period = 'year' and salary_max is not null and salary_max between 6 and 200;

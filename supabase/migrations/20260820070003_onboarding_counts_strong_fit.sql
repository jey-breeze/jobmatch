drop function if exists public.onboarding_counts(text[], text[], text[], text[], integer, boolean, integer);

create or replace function public.onboarding_counts(
  p_titles        text[]  default '{}',
  p_locations     text[]  default '{}',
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
  title_clause    text := 'true';
  place_clause    text;
  strong_clause   text;
  sql             text;
begin
  if coalesce(array_length(p_titles, 1), 0) > 0 then
    select string_agg(format('j.title ilike %L', '%' || t || '%'), ' or ')
      into title_clause
      from unnest(p_titles) as t
     where length(trim(t)) > 0;
    title_clause := coalesce('(' || title_clause || ')', 'true');
  end if;

  -- "Strong" must mean more than the title clause already does. Matching on
  -- seniority was tried and was useless: a target title like "Staff Product
  -- Designer" already contains the level, so strong equalled total exactly.
  -- Reachability is a genuinely independent signal — a role you could take
  -- without moving, i.e. remote, or in a place you named.
  if coalesce(array_length(p_locations, 1), 0) > 0 then
    select string_agg(format('j.location ilike %L', '%' || l || '%'), ' or ')
      into place_clause
      from unnest(p_locations) as l
     where length(trim(l)) > 0;
  end if;

  strong_clause := case
    when place_clause is null or place_clause = ''
      then 'j.remote_mode = ''remote'''
    else format('(j.remote_mode = ''remote'' or %s)', place_clause)
  end;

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
      and (%L::text[] = '{}' or not (j.dealbreaker_flags && %L::text[]))
      and (%s is null or j.salary_max is null or j.salary_max >= %s)
      and (%L::boolean is false or j.salary_max is not null)
      and (%L::text[] = '{}' or j.remote_mode is null or j.remote_mode::text = any(%L::text[]))
  $q$,
    strong_clause,
    case when p_target is null then 'false'
         else format('j.salary_max >= %s', p_target) end,
    title_clause,
    p_dealbreakers, p_dealbreakers,
    coalesce(p_floor::text, 'null'), coalesce(p_floor::text, 'null'),
    p_hide_unlisted,
    p_remote, p_remote
  );

  return query execute sql;
end;
$function$;

revoke execute on function public.onboarding_counts(text[], text[], text[], text[], integer, boolean, integer) from public;
grant execute on function public.onboarding_counts(text[], text[], text[], text[], integer, boolean, integer) to authenticated, service_role;

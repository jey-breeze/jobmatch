-- Make the onboarding panel's headline number respond to "Where".
--
-- `p_locations` only ever reached the `strong` expression; the main WHERE had
-- no location predicate. So the big "LIVE MATCHES" number was location-blind —
-- it read 679 whether the user picked Portland, three cities, or nowhere —
-- while the "Strong fits" row underneath moved. Worse, the number the user
-- wanted was already being computed: with Portland alone, `strong` was 162,
-- which is exactly what `total` should have said.
--
-- So the place clause moves into the WHERE, where the UI has always implied it
-- was. A job is reachable if it is remote or sits in a place the user named;
-- naming no place filters nothing.
--
-- That leaves `strong` needing a meaning of its own, since "reachable" is now
-- true of every counted row. It becomes level fit, which also gives the
-- Seniority chips something to move — today they change no number on the
-- panel at all.
--
-- Level fit is deliberately null-tolerant: only about 31% of postings state a
-- level (32,674 of 104,870), so requiring one would bury two thirds of the
-- index for missing data rather than for being a poor fit. This counts roles
-- whose stated level does not CONTRADICT the user, which is the honest claim
-- the data supports.
-- Dropped explicitly first: `create or replace` matches on the full argument
-- list, so adding p_seniority creates a SECOND function rather than replacing
-- the first. Two overloads sharing their leading parameters are ambiguous the
-- moment a caller omits the trailing defaults — which is exactly how PostgREST
-- invokes an RPC, sending only the keys it was given. Caught by the live call
-- failing with "function onboarding_counts(text[], text[]) is not unique".
drop function if exists public.onboarding_counts(
  text[], text[], text[], text[], integer, boolean, integer
);

create or replace function public.onboarding_counts(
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
  total bigint, remote bigint, disclosed bigint,
  unlisted bigint, strong bigint, at_target bigint
)
language plpgsql
stable
set search_path to ''
as $function$
declare
  title_clause  text := 'true';
  place_clause  text;
  where_place   text := 'true';
  strong_clause text;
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
       -- Belt and braces: the client strips this sentinel, but a client that
       -- does not would send it as a place to match a job's location text
       -- against, which matches nothing and would silently collapse the count
       -- to remote-only roles. Ignoring it here means the function cannot be
       -- broken by a stale deploy.
       and lower(trim(l)) <> 'anywhere in the us';
  end if;

  -- Remote counts as reachable from anywhere, so it is never filtered out by
  -- naming a city. "Anywhere in the US" is a stance rather than a place and is
  -- stripped by the caller, arriving here as an empty array.
  if place_clause is not null and place_clause <> '' then
    where_place := format('(j.remote_mode = ''remote'' or %s)', place_clause);
  end if;

  if coalesce(array_length(p_seniority, 1), 0) > 0 then
    strong_clause := format(
      '(j.seniority_level is null or j.seniority_level::text = any(%L::text[]))',
      p_seniority
    );
  else
    -- Nothing to judge level against; fall back to reachability, which is the
    -- whole filtered set unless the user named no place either.
    strong_clause := where_place;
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
    where_place,
    p_dealbreakers, p_dealbreakers,
    coalesce(p_floor::text, 'null'), coalesce(p_floor::text, 'null'),
    p_hide_unlisted,
    p_remote, p_remote
  );

  return query execute sql;
end;
$function$;

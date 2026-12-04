-- Company search matches on letters and digits only, so "hinge health",
-- "hinge-health" and "HingeHealth" all find the company stored under the
-- board slug "hinge-health". Stripping everything else also makes LIKE
-- wildcards in the query impossible, so they no longer need escaping.
create or replace function public.search_companies(q text)
returns table (id uuid, name text, open_jobs integer, has_board boolean)
language sql
stable
security definer
set search_path = public
as $$
  with needle as (
    select regexp_replace(lower(q), '[^[:alnum:]]+', '', 'g') as s
  ), found as (
    select c.id,
           coalesce(c.display_name, c.name) as name,
           (select count(*)::integer from public.jobs j where j.company_id = c.id and j.is_open) as open_jobs,
           c.job_source_id is not null as has_board,
           regexp_replace(lower(coalesce(c.display_name, c.name)), '[^[:alnum:]]+', '', 'g') as key
      from public.companies c
     where c.review_status <> 'blocked'
  )
  select f.id, f.name, f.open_jobs, f.has_board
    from found f, needle n
   where char_length(n.s) >= 2
     and f.key like '%' || n.s || '%'
     and (f.has_board or f.open_jobs > 0)
   order by f.key like n.s || '%' desc, f.open_jobs desc, f.name
   limit 8;
$$;

revoke all on function public.search_companies(text) from public, anon, authenticated;
grant execute on function public.search_companies(text) to authenticated;

notify pgrst, 'reload schema';

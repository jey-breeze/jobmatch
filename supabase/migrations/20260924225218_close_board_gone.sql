-- Close the jobs of a board that no longer exists (docs/INGEST-PLAN.md, PR 3).
--
-- close_board_unlisted holds a mass close until a second fetch agrees, and a
-- gone board is always a mass close (every job goes). By the time the runner
-- calls this, it has had that agreement several times over: the board answered
-- 404 on three runs spanning at least 5 days (or 403 or an unreadable response
-- for 14 days; timeouts and server errors never count). So this closes all of
-- the board's open jobs without the hold, at most p_max_close rows a call
-- (the caller loops on `remaining`), and a dry run only counts them.
--
-- Same ownership as close_board_unlisted: open jobs whose company is the
-- board's company and whose source type is the board's. Service role only.

create or replace function public.close_board_gone(
  p_source_id uuid,
  p_dry_run   boolean default true,
  p_max_close integer default 500
)
 returns table (open_owned integer, closed integer, remaining integer)
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_company uuid;
  v_type    public.job_source_type;
  v_open    integer;
  v_closed  integer := 0;
begin
  select c.id, s.type
    into v_company, v_type
    from public.job_sources s
    join public.companies c on c.job_source_id = s.id
   where s.id = p_source_id and s.user_id is null and s.active;

  if v_company is null then
    return query select 0, 0, 0;
    return;
  end if;

  select count(*)::integer into v_open
    from public.jobs j
   where j.company_id = v_company and j.source_type = v_type and j.is_open;

  if p_dry_run then
    return query select v_open, 0, v_open;
    return;
  end if;

  with victims as (
    select j.id
      from public.jobs j
     where j.company_id = v_company and j.source_type = v_type and j.is_open
     limit greatest(coalesce(p_max_close, 500), 0)
     for update skip locked
  )
  update public.jobs j set is_open = false from victims v where j.id = v.id;
  get diagnostics v_closed = row_count;

  return query select v_open, v_closed, v_open - v_closed;
end;
$function$;

revoke all on function public.close_board_gone(uuid, boolean, integer) from public, anon, authenticated;
grant execute on function public.close_board_gone(uuid, boolean, integer) to service_role;

notify pgrst, 'reload schema';

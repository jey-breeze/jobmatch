-- The description reader runs as a Server Action under the user's session, so
-- `authenticated` has to be able to claim budget. It never could: every call
-- from the feed failed with 42501 and was swallowed by the caller's catch,
-- which is why no posting has ever been read.
--
-- Granting execute alone would be a tenancy hole. The function takes the user
-- id as an argument and trusts it, so any signed-in user could exhaust another
-- user's daily cap by passing their id. It now refuses to act for anyone but
-- the caller; the service role still passes any id, since auth.uid() is null
-- for it and ingestion legitimately claims on a user's behalf.
--
-- Identical signature to the existing function, so this replaces it rather
-- than creating a second overload.
create or replace function public.claim_llm_calls(
  p_user_id uuid,
  p_count integer,
  p_cap integer
)
returns integer
language plpgsql
security definer
set search_path to ''
as $function$
declare
  current_calls integer;
  granted       integer;
  caller        uuid := auth.uid();
begin
  if caller is not null and p_user_id is distinct from caller then
    raise exception 'claim_llm_calls: cannot claim budget for another user'
      using errcode = '42501';
  end if;

  insert into public.llm_usage (user_id, day, calls)
  values (p_user_id, current_date, 0)
  on conflict (user_id, day) do nothing;

  select calls into current_calls
    from public.llm_usage
   where user_id = p_user_id and day = current_date
     for update;

  granted := greatest(0, least(p_count, p_cap - current_calls));

  if granted > 0 then
    update public.llm_usage
       set calls = calls + granted, updated_at = now()
     where user_id = p_user_id and day = current_date;
  end if;

  return granted;
end;
$function$;

revoke all on function public.claim_llm_calls(uuid, integer, integer) from public;
grant execute on function public.claim_llm_calls(uuid, integer, integer) to authenticated, service_role;

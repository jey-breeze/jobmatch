-- Fix the is_admin protection trigger: it must run SECURITY INVOKER.
--
-- 20260816000600 defined enforce_is_admin_immutable() as SECURITY DEFINER, which
-- sets current_user to the function owner (postgres) inside the body — and
-- postgres is in the allow-list, so the role check always passed and the revert
-- never fired. Verified against the live DB: a non-admin could still self-
-- escalate. A trigger that gates on the *caller's* role must be SECURITY INVOKER
-- so current_user is the actual role (authenticated / service_role / postgres).
create or replace function public.enforce_is_admin_immutable()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.is_admin is distinct from old.is_admin
     and current_user not in ('service_role', 'postgres', 'supabase_admin') then
    new.is_admin := old.is_admin;
  end if;
  return new;
end;
$$;

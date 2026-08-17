-- Close the admin self-escalation hole properly.
--
-- 20260816000400 tried `revoke update (is_admin) on profiles from authenticated`,
-- but that is a no-op: Supabase grants TABLE-level UPDATE on profiles to
-- authenticated, which covers every column, and a column-level revoke does not
-- override a table-level grant. Verified against the live DB: a normal user
-- could still set is_admin = true on their own row via the "own profile" policy.
--
-- Enforce it with a trigger instead. Any attempt to change is_admin from a
-- non-privileged role is silently reverted to the prior value — the escalation
-- simply doesn't take. Only service_role (the worker / server) and the DB
-- superuser roles (migrations, dashboard — how an admin is actually bootstrapped)
-- may change the flag.
create or replace function public.enforce_is_admin_immutable()
returns trigger
language plpgsql
security definer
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

create trigger profiles_protect_is_admin
  before update on public.profiles
  for each row execute function public.enforce_is_admin_immutable();

-- The earlier column revoke is harmless but misleading; drop it so the grant
-- state is clean and the trigger is the single source of enforcement.
grant update (is_admin) on public.profiles to authenticated;

-- Move is_admin() out of the API-exposed `public` schema.
--
-- is_admin() is an RLS helper: the companies / agency_block_list policies call
-- it as the querying user, so `authenticated` MUST retain EXECUTE (unlike the
-- service-role-only functions, which are simply revoked). Left in `public`, that
-- makes it a callable /rest/v1/rpc/is_admin endpoint — harmless (it only returns
-- the caller's own admin flag) but flagged by the security advisor. The Supabase-
-- recommended pattern is to keep RLS helpers in a schema PostgREST does not
-- serve. `private` is not in the exposed-schema list, so it never becomes an
-- endpoint, while RLS can still reference it.

create schema if not exists private;
-- USAGE lets authenticated resolve the function inside a policy expression; it
-- does NOT expose the schema via the API (exposure is PostgREST config, not grants).
grant usage on schema private to authenticated;

create or replace function private.is_admin()
returns boolean
language sql
security definer
stable
set search_path = ''
as $$
  select coalesce(
    (select p.is_admin from public.profiles p where p.id = (select auth.uid())),
    false
  );
$$;
revoke execute on function private.is_admin() from public;
grant  execute on function private.is_admin() to authenticated, service_role;

-- Repoint the policies, then drop the public version.
drop policy "admin manages companies"  on public.companies;
drop policy "admin manages block list" on public.agency_block_list;

create policy "admin manages companies" on public.companies
  for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

create policy "admin manages block list" on public.agency_block_list
  for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

drop function if exists public.is_admin();

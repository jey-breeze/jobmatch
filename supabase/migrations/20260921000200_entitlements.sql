-- Entitlements: a per-user usage counter and an atomic claim function, so every
-- gated feature is a named key with a numeric limit rather than an ad hoc check.
-- Modeled line for line on claim_llm_calls (llm_usage + the SECURITY DEFINER
-- claim function): fail-closed on spend, and the auth.uid() guard means the same
-- function is safe called with either the user session client or the service
-- role. Grants mirror the live claim_llm_calls posture exactly: revoked from
-- public/anon, granted to authenticated and service_role.

create table public.entitlement_usage (
  user_id    uuid not null references auth.users (id) on delete cascade,
  key        text not null,
  period_key text not null,          -- 'YYYY-MM' for monthly limits, 'lifetime' otherwise
  used       int  not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, key, period_key)
);

alter table public.entitlement_usage enable row level security;

-- Users read their own usage (for the UI meter). No insert/update/delete policy
-- for authenticated: every write goes through claim_entitlement, which runs as
-- definer and is the only thing allowed to move the counter.
create policy "own entitlement_usage select" on public.entitlement_usage
  for select to authenticated using ((select auth.uid()) = user_id);

-- Atomically reserve up to p_count against (user, key, period), never exceeding
-- p_cap. Returns how many were granted (0 once the cap is spent). SECURITY
-- DEFINER so the counter cannot be moved except through this path; the auth.uid()
-- guard forbids claiming another user's budget when called with a user JWT, and
-- is skipped for the service role (auth.uid() is null).
create or replace function public.claim_entitlement(
  p_user_id    uuid,
  p_key        text,
  p_period_key text,
  p_count      integer,
  p_cap        integer
)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  current_used integer;
  granted      integer;
  caller       uuid := auth.uid();
begin
  if caller is not null and p_user_id is distinct from caller then
    raise exception 'claim_entitlement: cannot claim an entitlement for another user'
      using errcode = '42501';
  end if;

  insert into public.entitlement_usage (user_id, key, period_key, used)
  values (p_user_id, p_key, p_period_key, 0)
  on conflict (user_id, key, period_key) do nothing;

  select used into current_used
    from public.entitlement_usage
   where user_id = p_user_id and key = p_key and period_key = p_period_key
   for update;

  granted := greatest(0, least(p_count, p_cap - current_used));

  if granted > 0 then
    update public.entitlement_usage
       set used = used + granted, updated_at = now()
     where user_id = p_user_id and key = p_key and period_key = p_period_key;
  end if;

  return granted;
end;
$$;

-- Revoke from public AND anon: Supabase's default privileges grant execute on
-- new functions to anon directly, and revoking from public alone does not
-- remove that. anon must not reach this function, because for an unauthenticated
-- caller auth.uid() is null and the self-claim guard is skipped.
revoke all on function public.claim_entitlement(uuid, text, text, integer, integer) from public;
revoke all on function public.claim_entitlement(uuid, text, text, integer, integer) from anon;
grant execute on function public.claim_entitlement(uuid, text, text, integer, integer) to authenticated;
grant execute on function public.claim_entitlement(uuid, text, text, integer, integer) to service_role;

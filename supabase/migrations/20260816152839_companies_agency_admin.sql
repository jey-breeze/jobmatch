-- INGESTION-BUILD-SPEC §4 + WORKER-SPEC §4: the company registry, agency block
-- list, and admin-only review queue. Foundation for discovery (§5).

-- ----------------------------------------------------------------- global sources
-- WORKER-SPEC §4a — "do this first, blocks everything." A system-owned source
-- has a null user_id; discovery promotes `allowed` companies to these. At
-- 300 companies x N users, per-user source rows would be N redundant fetches of
-- every board.
alter table public.job_sources alter column user_id drop not null;

-- Authenticated users may read global (system) sources; only the service role
-- writes them. Per-user sources keep the existing "own job_sources" policy.
create policy "read global job_sources" on public.job_sources
  for select to authenticated using (user_id is null);

-- ----------------------------------------------------------------- enums
create type ats_platform as enum (
  'greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workable', 'workday', 'none'
);
create type company_resolution_status as enum ('pending', 'resolved', 'unreachable');
create type company_review_status     as enum ('allowed', 'pending', 'blocked');

-- ----------------------------------------------------------------- companies
-- WORKER-SPEC §4b schema + §4b review_status. Resolution is idempotent and
-- rerunnable — firms migrate ATS platforms, so `unreachable` is re-checked, not
-- deleted.
create table public.companies (
  id                uuid primary key default gen_random_uuid(),
  name              text not null,
  name_normalized   text not null,             -- lower(alnum) — dedupe + block match
  domain            text,
  ats_platform      ats_platform,
  ats_slug          text,
  resolution_status company_resolution_status not null default 'pending',
  review_status     company_review_status     not null default 'allowed',
  job_source_id     uuid references public.job_sources (id) on delete set null,
  priority          integer not null default 0,  -- user-requested outranks seed
  last_checked_at   timestamptz,
  created_at        timestamptz not null default now()
);

-- One row per (platform, slug); also fast lookups by normalized name.
create unique index companies_platform_slug_idx
  on public.companies (ats_platform, ats_slug)
  where ats_platform is not null and ats_slug is not null;
create index companies_name_normalized_idx on public.companies (name_normalized);
create index companies_review_status_idx   on public.companies (review_status);

-- ----------------------------------------------------------------- block list
-- §4a — banned agencies matched by normalized name AND/OR ATS slug AND/OR domain
-- (agencies rebrand and reuse slugs).
create table public.agency_block_list (
  id              uuid primary key default gen_random_uuid(),
  label           text not null,
  name_normalized text not null,
  ats_slug        text,
  domain          text,
  created_at      timestamptz not null default now()
);
create index agency_block_name_idx on public.agency_block_list (name_normalized);
create index agency_block_slug_idx on public.agency_block_list (ats_slug) where ats_slug is not null;
create index agency_block_domain_idx on public.agency_block_list (domain) where domain is not null;

-- ----------------------------------------------------------------- admin identity
alter table public.profiles add column if not exists is_admin boolean not null default false;

-- Close the privilege-escalation hole: the "own profile" RLS policy is `for all`,
-- so without this a user could set is_admin = true on their own row. Column-level
-- revoke leaves them able to edit every other profile field; only the service
-- role (or a DB admin) can grant admin.
revoke update (is_admin) on public.profiles from authenticated, anon;

-- Helper the RLS policies call. SECURITY DEFINER so it reads profiles as owner
-- (bypasses the "own profile" policy) — that avoids RLS recursion and lets a
-- policy check *another* row's admin flag. STABLE: one value per statement.
create or replace function public.is_admin()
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
revoke execute on function public.is_admin() from public;
grant  execute on function public.is_admin() to authenticated, service_role;

-- ----------------------------------------------------------------- RLS
-- Security is enforced here, not by hiding UI. Both tables are admin-only for
-- users; the service-role worker bypasses RLS entirely. An RLS-enabled table
-- with only admin policies denies all non-admin users by default.
alter table public.companies        enable row level security;
alter table public.agency_block_list enable row level security;

create policy "admin manages companies" on public.companies
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "admin manages block list" on public.agency_block_list
  for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ----------------------------------------------------------------- seed agencies
-- §4a starter list. Matched loosely by normalized name (and by slug/domain when
-- discovery supplies them). Extend over time from the review queue.
insert into public.agency_block_list (label, name_normalized)
select label, regexp_replace(lower(label), '[^a-z0-9]+', '', 'g')
from (values
  ('Robert Half'), ('TEKsystems'), ('Insight Global'), ('Aerotek'), ('Actalent'),
  ('Allegis Group'), ('Aston Carter'), ('Apex Systems'), ('Randstad'),
  ('Randstad Digital'), ('Adecco'), ('LHH'), ('ManpowerGroup'), ('Manpower'),
  ('Experis'), ('Kelly Services'), ('Kforce'), ('Michael Page'), ('PageGroup'),
  ('Hays'), ('Robert Walters'), ('Beacon Hill'), ('Motion Recruitment'),
  ('CyberCoders'), ('Jobot'), ('Collabera'), ('Judge Group'), ('System One'),
  ('Yoh'), ('Volt'), ('Spherion'), ('Express Employment'),
  ('Signature Consultants'), ('Mondo'), ('Harnham'), ('Nigel Frank'),
  ('Oxford Global Resources')
) as seed(label)
on conflict do nothing;

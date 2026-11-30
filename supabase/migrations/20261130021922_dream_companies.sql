-- Dream companies (docs/DREAM-COMPANIES-PLAN.md): up to 10 companies a person
-- really wants to work for. Their jobs rank first in the feed, show a star,
-- and new ones are pointed out on Home.

-- 1. The name people know. companies.name is often the board slug
--    ("consumeredge"); the jobs carry the real name ("ConsumerEdge"). Filled
--    here from each company's most common job company name, and by ingestion
--    for companies added later.
alter table public.companies add column display_name text;

with counted as (
  select company_id, company, count(*) as n
    from public.jobs
   where company_id is not null
   group by company_id, company
), best as (
  select distinct on (company_id) company_id, company
    from counted
   order by company_id, n desc, company
)
update public.companies c
   set display_name = best.company
  from best
 where best.company_id = c.id;

-- 2. The list. A row names a tracked company, or asks for one Weavio doesn't
--    track yet by name. Read, add and remove; no edits. Deleted with the
--    account and with the company.
create table public.dream_companies (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  company_id     uuid references public.companies (id) on delete cascade,
  requested_name text,
  created_at     timestamptz not null default now(),
  constraint dream_companies_one_target check ((company_id is null) <> (requested_name is null)),
  constraint dream_companies_requested_name_length
    check (requested_name is null or char_length(btrim(requested_name)) between 2 and 80)
);

create unique index dream_companies_user_company_idx
  on public.dream_companies (user_id, company_id) where company_id is not null;
create unique index dream_companies_user_request_idx
  on public.dream_companies (user_id, lower(btrim(requested_name))) where requested_name is not null;
-- Ingestion looks up every dream company's board; the company cascade too.
create index dream_companies_company_idx
  on public.dream_companies (company_id) where company_id is not null;

alter table public.dream_companies enable row level security;

create policy "own dream_companies select" on public.dream_companies
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "own dream_companies insert" on public.dream_companies
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own dream_companies delete" on public.dream_companies
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Explicit grants (docs/MIGRATIONS.md rule 4).
revoke all on table public.dream_companies from public, anon, authenticated;
grant select, insert, delete on table public.dream_companies to authenticated;
grant select, insert, update, delete on table public.dream_companies to service_role;

-- 3. The cap. Ten for everyone for now; a paid plan may raise it later.
--    Requests count toward it.
create function public.dream_companies_cap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(*) from public.dream_companies where user_id = new.user_id) >= 10 then
    raise exception 'You can have up to 10 dream companies.'
      using errcode = 'check_violation', hint = 'dream_companies_cap';
  end if;
  return new;
end;
$$;

revoke all on function public.dream_companies_cap() from public, anon, authenticated;

create trigger dream_companies_cap
  before insert on public.dream_companies
  for each row execute function public.dream_companies_cap();

-- 4. Search. companies stays admin-only; this returns names, open role counts
--    and whether Weavio fetches the company's board, nothing else. Companies
--    with neither a board nor an open job are left out: there'd be nothing to
--    show for them. LIKE wildcards in the query are matched literally.
create function public.search_companies(q text)
returns table (id uuid, name text, open_jobs integer, has_board boolean)
language sql
stable
security definer
set search_path = public
as $$
  with needle as (
    select replace(replace(replace(lower(btrim(q)), '\', '\\'), '%', '\%'), '_', '\_') as s
  ), found as (
    select c.id,
           coalesce(c.display_name, c.name) as name,
           (select count(*)::integer from public.jobs j where j.company_id = c.id and j.is_open) as open_jobs,
           c.job_source_id is not null as has_board,
           lower(coalesce(c.display_name, c.name)) like n.s || '%' as prefix
      from public.companies c, needle n
     where char_length(n.s) >= 2
       and c.review_status <> 'blocked'
       and lower(coalesce(c.display_name, c.name)) like '%' || n.s || '%'
  )
  select id, name, open_jobs, has_board
    from found
   where has_board or open_jobs > 0
   order by prefix desc, open_jobs desc, name
   limit 8;
$$;

revoke all on function public.search_companies(text) from public, anon, authenticated;
grant execute on function public.search_companies(text) to authenticated;

-- 5. The viewer's own list, with the same names and counts.
create function public.my_dream_companies()
returns table (
  id uuid,
  company_id uuid,
  name text,
  requested_name text,
  open_jobs integer,
  has_board boolean,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = public
as $$
  select d.id,
         d.company_id,
         coalesce(c.display_name, c.name, d.requested_name) as name,
         d.requested_name,
         case when c.id is null then 0
              else (select count(*)::integer from public.jobs j where j.company_id = c.id and j.is_open)
         end as open_jobs,
         coalesce(c.job_source_id is not null, false) as has_board,
         d.created_at
    from public.dream_companies d
    left join public.companies c on c.id = d.company_id
   where d.user_id = (select auth.uid())
   order by d.created_at;
$$;

revoke all on function public.my_dream_companies() from public, anon, authenticated;
grant execute on function public.my_dream_companies() to authenticated;

-- 6. job_feed gains company_id (at the end, so the replace keeps every
--    existing column), so the feed can tell dream company jobs apart.
create or replace view public.job_feed with (security_invoker = on) as
 WITH latest AS (
         SELECT DISTINCT ON (decisions.user_id, decisions.job_id) decisions.user_id,
            decisions.job_id,
            decisions.action
           FROM decisions
          ORDER BY decisions.user_id, decisions.job_id, decisions.created_at DESC
        ), ever_applied AS (
         SELECT DISTINCT decisions.user_id,
            decisions.job_id
           FROM decisions
          WHERE decisions.action = 'applied'::decision_action
        )
 SELECT m.user_id,
    j.id AS job_id,
    j.title,
    j.company,
    j.location,
    j.remote_mode,
    j.salary_min,
    j.salary_max,
    j.salary_currency,
    j.description,
    j.url,
    j.source_type,
    j.source_name,
    j.posted_at,
    j.first_seen_at,
    m.score,
    m.reasoning,
    m.signals,
    m.scored_by,
    m.scored_at,
        CASE
            WHEN a.job_id IS NOT NULL THEN 'applied'::text
            WHEN l.action IS NULL THEN 'pending'::text
            WHEN l.action = 'approve'::decision_action THEN 'save'::text
            ELSE l.action::text
        END AS status,
    j.salary_period,
    j.company_id
   FROM job_matches m
     JOIN jobs j ON j.id = m.job_id
     LEFT JOIN latest l ON l.user_id = m.user_id AND l.job_id = m.job_id
     LEFT JOIN ever_applied a ON a.user_id = m.user_id AND a.job_id = m.job_id
  WHERE j.is_open OR l.action IS NOT NULL;

notify pgrst, 'reload schema';

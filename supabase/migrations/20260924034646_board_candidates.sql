-- Employer boards found through extension captures (extension plan Step 1.7).
--
-- A capture on a Greenhouse, Lever or Ashby posting names the employer's whole
-- board. Queuing it lets the worker run it through discovery's normal path
-- (validate against the ATS, agency gate, companies row, promotion to a global
-- source), so every user gets that employer's jobs with open and close
-- tracking, instead of one private captured row.
--
-- A queue rather than a pending `companies` row: discovery skips any board that
-- already has a companies row (existingSlugs), so an unvalidated row would be
-- stranded. The worker drains this table into processCandidates unchanged.
--
-- Anonymous by design: nothing records who captured the board.

alter type public.company_discovery_source add value if not exists 'extension';

create table if not exists public.board_candidates (
  ats_platform  public.ats_platform not null,
  ats_slug      text not null,
  first_seen_at timestamptz not null default now(),
  -- How many captures pointed here; boards more people look at go first.
  captures      integer not null default 1,
  primary key (ats_platform, ats_slug),
  constraint board_candidates_platform_check
    check (ats_platform in ('greenhouse', 'lever', 'ashby')),
  constraint board_candidates_slug_check
    check (ats_slug ~ '^[a-z0-9][a-z0-9._-]*$' and length(ats_slug) <= 100)
);

-- Service role only: RLS on with no policies, and no grants to app roles.
alter table public.board_candidates enable row level security;
revoke all on public.board_candidates from anon, authenticated;

-- Queue a board unless discovery already knows it. Idempotent; a repeat
-- capture only bumps the count.
create or replace function public.queue_board_candidate(p_platform public.ats_platform, p_slug text)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if exists (
    select 1 from public.companies c where c.ats_platform = p_platform and c.ats_slug = p_slug
  ) then
    return;
  end if;

  insert into public.board_candidates (ats_platform, ats_slug)
  values (p_platform, p_slug)
  on conflict (ats_platform, ats_slug)
  do update set captures = public.board_candidates.captures + 1;
end;
$function$;

revoke all on function public.queue_board_candidate(public.ats_platform, text) from public, anon, authenticated;
grant execute on function public.queue_board_candidate(public.ats_platform, text) to service_role;

-- Workday as a job source (extension plan Step 1.8).
--
-- 1. 'workday' in job_source_type: a runnable feed type (the Workday adapter)
--    and a job origin.
-- 2. The capture queue accepts Workday boards. A Workday board is three parts,
--    tenant, the wdN host number, and the site, stored lowercased (Workday
--    treats the site case-insensitively, verified live) as
--    `tenant/wdN/site`, e.g. `nvidia/wd5/nvidiaexternalcareersite`. The other
--    platforms keep their single-segment slug rule.
--
-- ats_platform already has 'workday'.

alter type public.job_source_type add value if not exists 'workday';

alter table public.board_candidates drop constraint if exists board_candidates_platform_check;
alter table public.board_candidates drop constraint if exists board_candidates_slug_check;

alter table public.board_candidates
  add constraint board_candidates_slug_check check (
    length(ats_slug) <= 200
    and (
      (ats_platform in ('greenhouse', 'lever', 'ashby') and ats_slug ~ '^[a-z0-9][a-z0-9._-]*$')
      or (ats_platform = 'workday' and ats_slug ~ '^[a-z0-9][a-z0-9-]*/wd[0-9]{1,3}/[a-z0-9][a-z0-9_.-]*$')
    )
  );

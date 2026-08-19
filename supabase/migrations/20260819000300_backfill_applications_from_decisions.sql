-- One-time backfill: materialize existing tracker cards from decision history,
-- so the /tracker board isn't empty for jobs decided before auto-seed existed
-- (docs/STRUCTURE-BUILD-SPEC.md §8). Mirrors the going-forward stageForDecision
-- mapping: latest decision per (user, job) of approve/save -> Saved,
-- applied -> Applied; a job whose latest decision is deny (or pending) is
-- skipped. Idempotent via ON CONFLICT DO NOTHING -- never overwrites a card the
-- user has already moved.
insert into public.applications (user_id, job_id, stage)
select d.user_id,
       d.job_id,
       case d.action
         when 'applied' then 'applied'::public.application_stage
         else 'saved'::public.application_stage
       end
from (
  select distinct on (user_id, job_id) user_id, job_id, action
  from public.decisions
  order by user_id, job_id, created_at desc
) d
where d.action in ('approve', 'save', 'applied')
on conflict (user_id, job_id) do nothing;

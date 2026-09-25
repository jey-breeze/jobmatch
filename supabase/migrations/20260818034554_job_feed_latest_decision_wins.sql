-- job_feed previously made 'applied' permanently sticky: once any decision
-- with action='applied' existed for a (user, job), status showed 'applied'
-- forever, no matter what was recorded afterward (an `ever_applied` CTE
-- unconditionally overrode the latest decision). That was intentional --
-- applied is meant to be the strongest signal -- but it also meant there was
-- no way to move a job out of Applied once it landed there.
--
-- Per explicit request, status now always reflects the single latest
-- decision (or 'pending' if none exists yet). decisions remains append-only
-- and untouched; only how status is *derived* from it changes. Removing a
-- job from Applied means recording a new decision (the UI does this via the
-- existing 'approve' action) -- it does not undo the learning-weight nudge
-- the original 'applied' decision already applied; only future status.

-- As applied, this dropped security_invoker; the next migration
-- (restore_job_feed_security_invoker) puts it back.
create or replace view public.job_feed as
with latest as (
  select distinct on (d.user_id, d.job_id)
    d.user_id,
    d.job_id,
    d.action
  from public.decisions d
  order by d.user_id, d.job_id, d.created_at desc
)
select
  m.user_id,
  j.id as job_id,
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
  case
    when l.action is null then 'pending'::text
    else l.action::text
  end as status
from public.job_matches m
join public.jobs j on j.id = m.job_id
left join latest l on l.user_id = m.user_id and l.job_id = m.job_id
where j.is_open or l.action is not null;

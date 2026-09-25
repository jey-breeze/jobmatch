-- salary_period is appended rather than placed beside the other salary columns:
-- CREATE OR REPLACE VIEW can only add columns at the end, and dropping the view
-- would break anything depending on it.
create or replace view public.job_feed with (security_invoker = on) as
with latest as (
  select distinct on (user_id, job_id) user_id, job_id, action
    from public.decisions
   order by user_id, job_id, created_at desc
),
ever_applied as (
  select distinct user_id, job_id from public.decisions where action = 'applied'
)
select
  m.user_id, j.id as job_id, j.title, j.company, j.location, j.remote_mode,
  j.salary_min, j.salary_max, j.salary_currency, j.description, j.url,
  j.source_type, j.source_name, j.posted_at, j.first_seen_at,
  m.score, m.reasoning, m.signals, m.scored_by, m.scored_at,
  case
    when a.job_id is not null then 'applied'
    when l.action is null     then 'pending'
    else l.action::text
  end as status,
  j.salary_period
from public.job_matches m
join public.jobs j          on j.id = m.job_id
left join latest l          on l.user_id = m.user_id and l.job_id = m.job_id
left join ever_applied a    on a.user_id = m.user_id and a.job_id = m.job_id
where j.is_open or l.action is not null;

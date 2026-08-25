-- Retire the `approve` decision action. A saved role is one you approve of, and
-- a second "keep" verb only confused people, so the app now writes only save /
-- applied / deny. The `decision_action` enum keeps `approve` as a value
-- (Postgres cannot drop an enum value, and the append-only log holds five
-- historical `approve` rows), but nothing new ever writes it.
--
-- The job_feed view maps those historical rows to `save` so they stay in the
-- Saved tab instead of deriving to a status no tab collects. The log itself is
-- never rewritten.
create or replace view public.job_feed with (security_invoker = on) as
with latest as (
  select distinct on (decisions.user_id, decisions.job_id)
         decisions.user_id, decisions.job_id, decisions.action
    from decisions
   order by decisions.user_id, decisions.job_id, decisions.created_at desc
),
ever_applied as (
  select distinct decisions.user_id, decisions.job_id
    from decisions
   where decisions.action = 'applied'::decision_action
)
select m.user_id,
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
        when a.job_id is not null then 'applied'::text
        when l.action is null then 'pending'::text
        when l.action = 'approve'::decision_action then 'save'::text
        else l.action::text
    end as status,
    j.salary_period
   from job_matches m
     join jobs j on j.id = m.job_id
     left join latest l on l.user_id = m.user_id and l.job_id = m.job_id
     left join ever_applied a on a.user_id = m.user_id and a.job_id = m.job_id
  where j.is_open or l.action is not null;

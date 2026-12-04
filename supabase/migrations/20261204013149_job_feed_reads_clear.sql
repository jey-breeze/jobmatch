-- job_feed reads a 'clear' decision as undecided. Applied used to stick
-- forever (any 'applied' row ever); now it sticks until the person clears it,
-- so "Remove from Applied" works and an apply after that counts again.
-- A cleared job that has since closed leaves the feed like any undecided one.
-- Same columns, same order, so the view's grants and readers are unchanged.
create or replace view public.job_feed with (security_invoker = on) as
 WITH latest AS (
         SELECT DISTINCT ON (decisions.user_id, decisions.job_id) decisions.user_id,
            decisions.job_id,
            decisions.action
           FROM decisions
          ORDER BY decisions.user_id, decisions.job_id, decisions.created_at DESC
        ), last_clear AS (
         SELECT decisions.user_id,
            decisions.job_id,
            max(decisions.created_at) AS cleared_at
           FROM decisions
          WHERE decisions.action = 'clear'::decision_action
          GROUP BY decisions.user_id, decisions.job_id
        ), ever_applied AS (
         SELECT DISTINCT d.user_id,
            d.job_id
           FROM decisions d
             LEFT JOIN last_clear c ON c.user_id = d.user_id AND c.job_id = d.job_id
          WHERE d.action = 'applied'::decision_action
            AND (c.cleared_at IS NULL OR d.created_at > c.cleared_at)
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
            WHEN l.action IS NULL OR l.action = 'clear'::decision_action THEN 'pending'::text
            WHEN l.action = 'approve'::decision_action THEN 'save'::text
            ELSE l.action::text
        END AS status,
    j.salary_period,
    j.company_id
   FROM job_matches m
     JOIN jobs j ON j.id = m.job_id
     LEFT JOIN latest l ON l.user_id = m.user_id AND l.job_id = m.job_id
     LEFT JOIN ever_applied a ON a.user_id = m.user_id AND a.job_id = m.job_id
  WHERE j.is_open
     OR a.job_id IS NOT NULL
     OR (l.action IS NOT NULL AND l.action <> 'clear'::decision_action);

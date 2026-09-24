-- What period the posting stated its pay in.
--
-- `salary_min`/`salary_max` stay ANNUALIZED so every filter, count and score in
-- the app keeps working on one scale. This records what the employer actually
-- wrote, so the UI can show "$18–28/hr" rather than the $37,440–58,240 we
-- derived — a number no employer published.
--
-- It also flags where the annualization is an assumption: x2080 presumes
-- full-time, year-round work, which a contract or part-time role is not. A
-- consumer that cares can divide back out (the multiplier is exact) or simply
-- show the rate as posted.
alter table public.jobs
  add column if not exists salary_period text not null default 'year';

alter table public.jobs drop constraint if exists jobs_salary_period_check;
alter table public.jobs add constraint jobs_salary_period_check
  check (salary_period in ('year', 'month', 'week', 'day', 'hour'));

comment on column public.jobs.salary_period is
  'Period the posting stated pay in. salary_min/max remain annualized; this is for display and for knowing when x2080 was assumed.';

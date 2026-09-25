-- Phase 3 of scoring against requirements: per-user AI verdicts on whether the
-- résumé meets each of a posting's requirements (src/lib/jobs/judge-requirements.ts).
--
-- One row per (user, job). `verdicts` is an array of
-- { label, status: met|unmet|unknown, evidence } keyed by the requirement's
-- label. `resume_id` is the résumé that was judged: scoring and the card only
-- use a row whose resume_id is the user's active résumé, so a new upload makes
-- old verdicts stale without deleting anything.
--
-- Written by the nightly per-user cycle with the service role. Users read
-- their own rows (the decision card's checklist). No user write policy.
-- Deleted with the account (auth.users cascade) and with the job.
-- resume_id is not a foreign key on purpose: a replaced résumé's verdicts are
-- simply ignored, and the row is overwritten the next time the job is judged.

create table public.requirement_verdicts (
  user_id    uuid not null references auth.users (id) on delete cascade,
  job_id     uuid not null references public.jobs (id) on delete cascade,
  resume_id  uuid not null,
  verdicts   jsonb not null default '[]'::jsonb,
  model      text,
  created_at timestamptz not null default now(),
  primary key (user_id, job_id)
);

-- The job cascade deletes by job_id; without this it scans the table.
create index requirement_verdicts_job_idx on public.requirement_verdicts (job_id);

alter table public.requirement_verdicts enable row level security;

create policy "own requirement_verdicts select" on public.requirement_verdicts
  for select to authenticated using ((select auth.uid()) = user_id);

-- Explicit grants (docs/MIGRATIONS.md rule 4): the live project's default
-- privileges would also grant anon, and a rebuilt project would grant nothing.
revoke all on table public.requirement_verdicts from public, anon, authenticated;
grant select on table public.requirement_verdicts to authenticated;
grant select, insert, update, delete on table public.requirement_verdicts to service_role;

notify pgrst, 'reload schema';

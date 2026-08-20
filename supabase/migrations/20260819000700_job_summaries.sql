-- Cached, LLM-reformatted job descriptions (one row per job, computed lazily
-- the first time a job is opened). Kept in its own table rather than a column
-- on `jobs` so the "jobs is written only by ingestion" invariant (CLAUDE.md #2)
-- stays intact. Global/shared: the first user to open a job populates it for
-- everyone. Authenticated users read; only the service role writes (the reform
-- runs server-side through our guarded LLM path, so users can't inject content).
create table public.job_summaries (
  job_id     uuid primary key references public.jobs (id) on delete cascade,
  sections   jsonb not null,
  model      text,
  created_at timestamptz not null default now()
);

alter table public.job_summaries enable row level security;

create policy "read job_summaries" on public.job_summaries
  for select to authenticated using (true);

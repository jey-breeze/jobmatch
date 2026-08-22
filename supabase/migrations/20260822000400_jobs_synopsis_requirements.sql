-- What one read of the description produces.
--
-- Both columns come from a single LLM call. Reading the ~940 tokens of
-- description is the whole cost; producing two outputs from that read rather
-- than two separate passes costs only the extra output tokens.
--
-- Per JOB, not per (job, user): the posting's asks are the same for everyone,
-- so this is generated once and shared across users. Whether a given person
-- MEETS them is decided in application code against their résumé, which keeps
-- the match instant, free, explainable, and correct the moment a new résumé
-- lands — none of which is true if the model does the matching.
alter table public.jobs
  add column if not exists synopsis text,
  add column if not exists requirements jsonb;

create index if not exists jobs_synopsis_missing_idx
  on public.jobs (id) where synopsis is null;

comment on column public.jobs.synopsis is
  'One or two plain sentences: what the person does, and for whom. Generated once per job.';
comment on column public.jobs.requirements is
  'Array of { label, kind, area?, years? } — what the posting asks for, not whether anyone meets it.';

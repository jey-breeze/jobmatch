alter table public.jobs
  add column if not exists last_seen_at timestamptz,
  add column if not exists is_open boolean not null default true;

create index if not exists jobs_source_ext_idx on public.jobs (source_type, external_id);
create index if not exists jobs_last_seen_idx on public.jobs (last_seen_at);

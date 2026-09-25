-- 1. merge the one existing duplicate (keep the newest content version)
delete from public.job_matches where job_id = '6dfaa301-9cc8-4d2f-97da-523f3b15432c';
delete from public.jobs        where id     = '6dfaa301-9cc8-4d2f-97da-523f3b15432c';

-- 2. canonical fingerprint = stable job identity (source + ATS external id)
create or replace function public.job_fingerprint(p_source public.job_source_type, p_external text)
returns text language sql immutable as $$
  select encode(extensions.digest(p_source::text || ':' || coalesce(p_external, ''), 'sha256'), 'hex')
$$;

-- 3. trigger enforces the canonical fingerprint on every write, so no writer can drift
create or replace function public.set_job_fingerprint()
returns trigger language plpgsql as $$
begin
  new.fingerprint := public.job_fingerprint(new.source_type, new.external_id);
  return new;
end $$;

drop trigger if exists trg_set_job_fingerprint on public.jobs;
create trigger trg_set_job_fingerprint
  before insert or update on public.jobs
  for each row execute function public.set_job_fingerprint();

-- 4. backfill every existing row to the new fingerprint
update public.jobs set fingerprint = public.job_fingerprint(source_type, external_id);

-- 5. explicit dedup key so upserts can target (source_type, external_id) cleanly
alter table public.jobs
  add constraint jobs_source_external_key unique (source_type, external_id);

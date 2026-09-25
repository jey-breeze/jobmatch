-- Jobs saved from the browser extension (extension build plan, Step 1.2).
--
-- `job_source_type` does double duty: it is a job's ORIGIN (jobs.source_type)
-- and a runnable feed's TYPE (job_sources.type). A job captured from a page the
-- user was reading has an origin — 'extension' — but there is no 'extension'
-- feed to configure or run. So the value is added to the enum for jobs, and a
-- check constraint keeps it out of job_sources.
--
-- The constraint compares the text form, because Postgres will not use an enum
-- value inside the transaction that adds it.

alter type public.job_source_type add value if not exists 'extension';

alter table public.job_sources
  add constraint job_sources_type_is_a_feed check (type::text <> 'extension');

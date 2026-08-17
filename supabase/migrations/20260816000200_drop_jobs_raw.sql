-- INGESTION-BUILD-SPEC §3. Nothing reads jobs.raw: the matcher reads only the
-- front of `description`, and `url` + `external_id` already let you re-find a
-- posting. Dropping it is the biggest per-row storage win before scaling to
-- thousands of jobs. runner.ts no longer writes it.
alter table public.jobs drop column if exists raw;

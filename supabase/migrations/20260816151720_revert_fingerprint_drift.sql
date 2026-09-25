-- Revert out-of-band DB changes made by an earlier session that had no access
-- to this repo. See docs/INGESTION-BUILD-SPEC.md §1. The repo migrations are the
-- source of truth; these live-DB changes were partly wrong.
--
-- What was wrong and why:
--
-- 1. Trigger `trg_set_job_fingerprint` overwrote the app's real, content-based
--    fingerprint (company + title + coarsened location, from normalize.ts) with
--    an identity hash of (source_type, external_id) on every write. That defeats
--    cross-source dedup entirely: the *same* job posted on Remotive and RemoteOK
--    gets two different fingerprints and lands as two rows. normalize.ts is the
--    only place fingerprints may be computed.
--
-- 2. `jobs_source_external_key` — UNIQUE (source_type, external_id) — is a latent
--    ingestion break. runner.ts upserts with `onConflict: 'fingerprint'` only; a
--    second unique constraint it doesn't know about throws mid-run and aborts the
--    whole ingestion cycle the first time two rows collide on that pair.
--
-- The ~316 existing rows carry the wrong (identity) fingerprints. They are early
-- build/test data and get wiped in a later, explicitly-confirmed step (§1c), so
-- there is deliberately no fingerprint-recompute here.

-- 1a. Drop the bad trigger and its functions.
drop trigger if exists trg_set_job_fingerprint on public.jobs;
drop function if exists public.set_job_fingerprint();
drop function if exists public.job_fingerprint(job_source_type, text);

-- 1b. Drop the stray unique constraint. jobs_fingerprint_key (the real one) stays.
alter table public.jobs drop constraint if exists jobs_source_external_key;

-- 1d. Record the out-of-band columns in repo migration history. They already
-- exist on the live DB; `if not exists` keeps this idempotent and lets a fresh
-- environment built purely from migrations match production. Used by §2
-- (staleness tracking).
alter table public.jobs add column if not exists last_seen_at timestamptz;
alter table public.jobs
  add column if not exists is_open boolean not null default true;

-- Supporting indexes for the §2 read/reconcile paths (harmless at current scale,
-- load-bearing at the 8-12k target).
create index if not exists jobs_open_idx on public.jobs (is_open) where is_open;
create index if not exists jobs_last_seen_idx on public.jobs (last_seen_at);

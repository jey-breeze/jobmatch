-- The prior migration's CREATE OR REPLACE VIEW omitted `security_invoker`,
-- which Postgres does NOT carry over from the view being replaced -- it
-- silently reset job_feed back to definer-style execution (flagged ERROR by
-- the Supabase security advisor immediately after that migration ran).
-- Restoring the original setting: the view must run as the querying user so
-- RLS on the underlying tables is enforced properly. Idempotent alongside
-- the now-corrected prior migration -- harmless if job_feed already has this
-- set, so this is safe to keep as its own migration for an accurate history.
alter view public.job_feed set (security_invoker = on);

-- The sectioned reformatter is gone.
--
-- It rewrote a whole description into headings and bullets so the old detail
-- pane could render it. The decision card renders no description at all — the
-- only route to the full text is the link out to the employer's posting — and
-- the one or two sentences it does show now live in `jobs.synopsis`, written
-- by the same call that extracts the requirements.
--
-- 13 rows, none read by anything since the card shipped.
drop table if exists public.job_summaries;

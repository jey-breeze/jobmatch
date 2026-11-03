-- Pre-beta lockdown, from the 2026-11-02 security audit.
--
-- 1. Captured jobs were readable by every signed-in user. "read jobs" was
--    using (true), and a job saved with the extension holds the page's URL
--    and up to 20k characters of its text; the privacy policy says such a job
--    is visible only to the person who saved it. Now an extension capture is
--    readable only by a user who has a match row for it. Every other job stays
--    readable by everyone signed in, as before. The EXISTS check runs only for
--    extension rows: the feed query measured 105 ms with this policy against
--    109 ms without it.
drop policy "read jobs" on public.jobs;
create policy "read jobs" on public.jobs
  for select to authenticated
  using (
    source_type <> 'extension'
    or exists (
      select 1 from public.job_matches m
       where m.job_id = jobs.id
         and m.user_id = (select auth.uid())
    )
  );

-- jobs is written only with the service role (CLAUDE.md); RLS already gave
-- users no write policy. Revoke the writes too, so a later policy can't open
-- them by accident.
revoke insert, update, delete, truncate on public.jobs from anon, authenticated;

-- 2. Any user could make themselves admin: "own profile" is FOR ALL and the
--    is_admin trigger guards UPDATE only, so a user could delete their own
--    profile row and insert it again with is_admin = true. The app never
--    inserts or deletes profiles as a user: handle_new_user (security definer)
--    creates the row, and delete_my_account removes it by cascade from
--    auth.users, which doesn't check these privileges. Users keep select and
--    update on their own row.
revoke insert, delete, truncate on public.profiles from anon, authenticated;

-- 3. Any user could insert a job_sources row with a made-up company name and
--    press "Run ingestion now", which runs with the service role and puts that
--    board's postings into the global jobs table under the false name. No app
--    code writes job_sources as a user; ingestion and the source registry use
--    the service role. Users keep reading their own and the global rows.
revoke insert, update, delete, truncate on public.job_sources from anon, authenticated;

-- 4. decisions is an append-only event log (CLAUDE.md), but "own decisions"
--    is FOR ALL, so a user could rewrite or delete their own history. The app
--    only inserts. Account deletion still removes the rows by cascade.
revoke update, delete, truncate on public.decisions from anon, authenticated;

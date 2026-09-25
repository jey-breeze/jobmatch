-- Corrections the user made to what we read off their résumé.
--
-- Stored beside the profile rather than on the résumé row, because a
-- correction belongs to the person and not to a file. Uploading a tweaked CV
-- next week must not silently revert "actually I have 3 years of finance, not
-- 7" — and that failure would be invisible when it happened.
--
-- Only the fields actually changed are present. `resumes.parsed` stays exactly
-- what the model read, so the two can always be shown side by side and a
-- correction can be reset.
alter table public.profiles
  add column if not exists resume_overrides jsonb not null default '{}'::jsonb;

comment on column public.profiles.resume_overrides is
  'User corrections to the parsed résumé signal, merged over resumes.parsed at read time. Survives re-upload.';

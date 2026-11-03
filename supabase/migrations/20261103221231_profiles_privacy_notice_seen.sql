-- The id of the last privacy-policy change notice this user dismissed
-- (PRIVACY_NOTICE in src/lib/legal.ts). The policy promises that a change to
-- what Weave collects or who it shares it with is announced in the app before
-- it takes effect; the banner shows until this matches the current notice.
-- Null means the user has dismissed none. The user writes it through the
-- existing "own profile" RLS policy, and it goes with the row on account
-- deletion. profiles' table grants already cover a new column.
alter table public.profiles add column privacy_notice_seen text;

comment on column public.profiles.privacy_notice_seen is
  'Id of the last privacy-policy change notice the user dismissed; null if none.';

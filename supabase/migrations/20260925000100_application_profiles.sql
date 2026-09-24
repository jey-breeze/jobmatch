-- The application profile (extension build plan, Step 3.1).
--
-- What job applications ask that the résumé doesn't reliably carry: name parts,
-- contact details, where the user lives, their links, and the eligibility
-- questions. The extension's autofill (Step 3.2) fills forms from this row.
--
-- Deliberately not stored: answers to voluntary self-identification questions
-- (gender, race, veteran, disability). `eeo_decline` only records that the user
-- wants "I don't wish to answer" chosen for them; anything else they answer on
-- the form themselves. Weave never holds that data.
--
-- User-owned: RLS lets a user read and write only their own row. The extension
-- reads it through /api/ext/profile with the service client, scoped to the
-- token's user.

create table public.application_profiles (
  user_id             uuid primary key references auth.users (id) on delete cascade,
  first_name          text check (char_length(first_name) <= 100),
  last_name           text check (char_length(last_name) <= 100),
  preferred_name      text check (char_length(preferred_name) <= 100),
  pronouns            text check (char_length(pronouns) <= 40),
  email               text check (char_length(email) <= 254),
  phone               text check (char_length(phone) <= 40),
  city                text check (char_length(city) <= 100),
  region              text check (char_length(region) <= 100),
  country             text check (char_length(country) <= 100),
  postal_code         text check (char_length(postal_code) <= 20),
  linkedin_url        text check (char_length(linkedin_url) <= 300),
  github_url          text check (char_length(github_url) <= 300),
  portfolio_url       text check (char_length(portfolio_url) <= 300),
  website_url         text check (char_length(website_url) <= 300),
  -- null = not set, so autofill leaves the question for the user.
  work_authorized     boolean,
  needs_sponsorship   boolean,
  willing_to_relocate boolean,
  eeo_decline         boolean not null default false,
  updated_at          timestamptz not null default now()
);

alter table public.application_profiles enable row level security;

create policy "own application_profiles select" on public.application_profiles
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "own application_profiles insert" on public.application_profiles
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own application_profiles update" on public.application_profiles
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

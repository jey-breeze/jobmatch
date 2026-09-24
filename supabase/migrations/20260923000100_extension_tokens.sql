-- Browser extension tokens (extension build plan, Step 0.1).
--
-- The extension authenticates with a long-lived bearer token rather than the
-- Supabase session cookie. A token is minted in Settings, shown to the user
-- once, and stored here only as a SHA-256 hash, so a database read never yields
-- a usable token. Tokens are high-entropy random strings (256 bits), so a fast
-- hash is sufficient; there is nothing to brute-force.
--
-- Revoking sets revoked_at rather than deleting, so the Settings list keeps a
-- record of what was connected and when it was last used.
--
-- Minting and revoking run as the signed-in user (RLS: own rows only). The
-- extension API routes validate a token with the service-role client, because
-- those requests carry no session; they look the hash up and scope every
-- operation to the user_id it resolves to.

create table public.extension_tokens (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  token_hash   text not null unique,
  label        text not null default 'Browser extension'
                 check (char_length(label) between 1 and 60),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);

create index extension_tokens_user_created_idx
  on public.extension_tokens (user_id, created_at desc);

alter table public.extension_tokens enable row level security;

-- Own rows only: select (to list), insert (to mint), update (to revoke).
-- No delete policy: a revoked token stays as a record.
create policy "own extension_tokens select" on public.extension_tokens
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "own extension_tokens insert" on public.extension_tokens
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own extension_tokens update" on public.extension_tokens
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

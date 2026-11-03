# Security notes

What protects this app, and the reasoning behind the parts that aren't obvious.
Read this before changing anything that spends money or touches the service-role
client.

## LLM spend is capped per user, per day

Signup is open, and two authenticated paths reach the Anthropic API:

| Path | Cost | Who can trigger it |
|---|---|---|
| Match scoring (`scoreNewJobsForUser`) | 1 call per newly-scored job | cron, and the Settings "Run ingestion now" button |
| Description reformatting (`getJobDetail`) | 1 call per *uncached* job opened | anyone signed in, for any of ~100k jobs |

Neither is bounded by anything a user can't simply repeat, and any signed-in
user can read every listed job (RLS on `jobs` hides only other people's
extension captures), so job ids are enumerable. Without a server-side cap, one account — or a stream of
throwaway accounts — can run up the bill.

The cap lives in Postgres, not in application code, so it survives across
requests, processes, and concurrent calls:

- `public.claim_llm_calls(user, count, cap)` atomically reserves against today's
  remaining budget (`select … for update`) and returns how many calls were
  granted. The caller spends **only what it is given**.
- `public.llm_usage` holds the per-user, per-day counter.
- `src/lib/matching/llmBudget.ts` wraps the RPC. It is **fail-closed on spend**:
  if the RPC errors, it grants 0 and the caller falls back to the deterministic
  path rather than spending uncapped.

`claim_llm_calls` and `claim_entitlement` are `SECURITY DEFINER` and a signed-in
user can execute them (checked live 2026-11-03). That is safe because each one
refuses a user id other than the caller's (`auth.uid()`), and a zero or negative
count grants nothing, so a user can only spend their own allowance, never raise
it or lower their usage. The cap a call passes is set by server code; a user
calling the RPC directly with a larger cap still only uses up their own counter.

Scoring stacks a second limit: `selectLlmCandidates` heuristically ranks every
pending job first (pure, no I/O) and only the top `LLM_SCORE_TOP_N` are eligible
for refinement, so the budget goes to the most promising jobs rather than
whichever were fetched first.

### If you add a new LLM path

Claim before you call. The pattern is three lines:

```ts
const granted = await claimLlmCalls(serviceClient, userId, 1, YOUR_CAP);
if (granted < 1) return fallback;
```

## LLM scoring is deliberately off

`useLlm: false` in both `refreshFeed` and the cron route. The LLM cold-start is a
marginal nudge that fades as the learned model takes over — see
`docs/ROADMAP.md`. This previously read `isLlmEnabled()` on the cron path, which
meant *adding an API key silently switched the daily cron onto paid scoring*.
If you flip it back on to A/B it, the budget above caps the blast radius.

## Secrets

- Only `NEXT_PUBLIC_*` vars may reach the browser. `ANTHROPIC_API_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY`, and `CRON_SECRET` must never be prefixed.
- `src/lib/llm.ts` and `src/lib/supabase/service.ts` import `server-only`, so an
  accidental Client Component import fails the build instead of shipping a
  broken client. Keep that import when editing those files.
- Vitest aliases `server-only` to the package's own `empty.js` (see
  `vitest.config.mts`), matching how Next resolves it under `react-server`.

## Database boundary

RLS is the real authorization boundary — the `anon` and `authenticated` roles
hold broad table grants by Supabase default, so **a new table without RLS
enabled is immediately world-readable and world-writable** via the public
PostgREST endpoint. When adding a table:

1. `alter table … enable row level security;`
2. Add a policy scoped to `(select auth.uid()) = user_id`.
3. Views over user data need `with (security_invoker = on)` or they run as the
   view owner and bypass RLS entirely. `job_feed` sets this.

`SECURITY DEFINER` functions must set `search_path = ''` and revoke `EXECUTE`
from `public, anon, authenticated`.

`profiles.is_admin` is protected by the `profiles_protect_is_admin` trigger,
which reverts any change made by a non-service role — without it, the permissive
self-update policy on `profiles` would let any user grant themselves admin. The
trigger guards UPDATE only, so users also have no INSERT or DELETE on
`profiles`: otherwise they could delete their row and insert it again as admin.

### Write privileges, not just policies

Several tables have a `FOR ALL` policy or default grants wider than the app
uses, so writes the app never makes are revoked from `anon` and
`authenticated` (migration `20261103234252`). Keep them revoked:

| Table | Users can | Revoked, and why |
|---|---|---|
| `jobs` | read listed jobs, and extension captures they have a match for | all writes: only the service role writes listings |
| `profiles` | read and update their own row | insert and delete: see `is_admin` above |
| `job_sources` | read their own and the global rows | all writes: a user-made source runs through service-role ingestion into the global `jobs` table |
| `decisions` | read and insert their own | update and delete: the log is append-only |

Account deletion still removes every row: `delete_my_account` is `SECURITY
DEFINER`, and the cascade from `auth.users` doesn't check these privileges.

## Headers

`next.config.ts` sets CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, a referrer
policy, and a permissions policy. Notes:

- `connect-src` includes the Supabase origin (plus `wss:` for Realtime) and, in
  development only, `ws://localhost:*` — the dev HMR socket is blocked without
  it.
- `script-src` still needs `'unsafe-inline'`/`'unsafe-eval'` for Next's dev
  overlay and inline bootstrap. Tightening to a nonce requires minting one per
  request in `src/proxy.ts`; that's a separate change.

## Known residual risks

- **Job descriptions are untrusted third-party text** fed to Haiku and rendered.
  Output is escaped React text with no auto-linking, so there's no XSS or
  clickable phishing — the residual risk is misleading copy only. Don't render
  description content as HTML or auto-link it.
- **Open signup.** There's no invite gate, so the per-user caps above are what
  bound aggregate cost. Add an allowlist before any public launch.

# Deploying JobMatch

> This is the original one-time setup. For how changes reach live now
> (PRs into `staging`, tested on the staging site, then one release PR into
> `main`), see `docs/STAGING.md`.

The app is build-verified (`npm run build` passes) and the Supabase project is already
provisioned and migrated. What's left is pushing the code to Vercel and setting five
environment variables.

## 1. Get the two missing secrets

| Secret | Where |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase dashboard → **Project Settings → API keys → `service_role`** |
| `ANTHROPIC_API_KEY` | [console.anthropic.com](https://console.anthropic.com) → API keys. **Optional** — without it the app runs on the deterministic scorer and heuristic resume parser. |

Add both to `.env.local` for local dev. `.env.local` is gitignored; never commit it.

## 2. Push to GitHub

```bash
cd ~/Desktop/JobMatch && git add -A && git commit -m "JobMatch: initial build" && gh repo create jobmatch --private --source=. --push
```

## 3. Import into Vercel

Vercel → **Add New → Project** → pick the `jobmatch` repo. Framework auto-detects as
Next.js; leave the build settings alone.

Before clicking Deploy, add these under **Environment Variables** (all environments):

| Name | Value |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://zfqiaccclqtbfdupqmnn.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `sb_publishable_h8J2-L3JUjWClurgN0qQQA_ECLnxnGO` |
| `SUPABASE_SERVICE_ROLE_KEY` | from step 1 |
| `ANTHROPIC_API_KEY` | from step 1 (optional) |
| `GROQ_API_KEY` | [console.groq.com](https://console.groq.com) → API keys. **Optional** — drives the interview coach's speech-to-text (Whisper). |
| `DEEPGRAM_API_KEY` | [console.deepgram.com](https://console.deepgram.com) → API keys. **Optional** — drives the interview coach's text-to-speech (Aura). |
| `CRON_SECRET` | any long random string — `openssl rand -hex 32` |
| `NEXT_PUBLIC_SITE_URL` | your deployed URL, e.g. `https://jobmatch.vercel.app` |

The two `NEXT_PUBLIC_*` values are inlined at **build** time — if you add them after the
first deploy, redeploy so they take effect.

The interview coach's **voice** mode turns on only when both `GROQ_API_KEY` and
`DEEPGRAM_API_KEY` are set; with either missing the coach stays text-only and
nothing errors. Set alerts and hard monthly caps on both provider accounts (see
`docs/COACH-PILOT.md`).

## 4. Point Supabase Auth at the deployed URL

Supabase dashboard → **Authentication → URL Configuration**:

- **Site URL**: your Vercel production URL
- **Redirect URLs**: add `https://<your-domain>/auth/callback`

Without this, magic links and email confirmations bounce back to `localhost`.

## 5. Verify

1. Sign in at `/login`.
2. Go to **Settings → Sources** and click **Run ingestion now**. You should see a per-source
   table of fetched/inserted counts.
3. Open `/feed` — jobs appear with match badges. Expand a card to see the per-feature
   breakdown behind the score.
4. Approve/deny/save a few, and hit Apply on one. Scores shift as the learning layer
   updates; Settings → Learning shows the decision count and adjusted weights.

`vercel.json` already registers the cron (`/api/cron/ingest`, every 6 hours). Vercel sends
`Authorization: Bearer $CRON_SECRET`, which the route checks.

## Notes

- **Cron on Hobby**: Vercel's Hobby plan **rejects the deployment outright** if a cron
  expression would fire more than once a day — it is not silently downgraded. `vercel.json`
  is therefore set to `0 7 * * *` (daily, 07:00 UTC). On Pro you can raise it to
  `0 */6 * * *` for 6-hourly ingestion. Hobby also caps function duration at 60s (the route
  sets `maxDuration = 60`); if a run times out with many sources, lower `limitPerSource`
  in `runIngestionForUser`.
- **Between scheduled runs**, Settings → Sources → "Run ingestion now" triggers the same
  pipeline on demand, so the daily cron isn't a practical limitation day to day.
- **Seed account**: a test account (`jesse@jobmatch.test`) was used during development
  and has been deleted. Sign up normally to test the app.
- **Storage**: the `resumes` bucket is private, with RLS keyed to the `{user_id}/…` path
  prefix. Nothing extra to configure.
- **Microphone (interview coach voice)**: `next.config.ts` sets
  `Permissions-Policy: microphone=(self)` (camera, geolocation, and payment stay
  denied) and adds `media-src 'self' blob: data:` to the CSP so recorded answers
  and synthesized audio work. The mic is scoped to this origin's own frames; no
  external origin is added to `connect-src` — the coach's voice round-trips go
  through this app's own Server Actions. Nothing to configure at deploy time; it
  is in the committed config.
- **Function region**: `vercel.json` pins functions to `iad1` (Washington, D.C.),
  next to the Supabase database in `us-east-1`. Without it, production ran pages
  near each visitor (San Francisco, Singapore, Paris), and every database call on a
  page crossed a continent or an ocean: the signed-in check alone took 250 to 370 ms
  in production against about 50 ms on staging, which already ran in `iad1`
  (2026-11-24). If the database ever moves, move this with it.

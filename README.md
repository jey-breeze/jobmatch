# JobMatch

Aggregates job listings from many sources, learns what you're actually interested in,
and shows every listing with a match % and a short "why this matched".

Multi-tenant from day one — proper auth, per-user data isolation via Postgres RLS, and
per-user onboarding — even though it starts with a single account.

## Stack

| Layer | Choice |
|---|---|
| Frontend | Next.js 16 (App Router), TypeScript, Tailwind v4 |
| Backend | Supabase — Postgres + Auth + RLS + Storage |
| Hosting | Vercel, with Vercel Cron for scheduled ingestion |
| LLM | Claude API (`claude-opus-5`) for resume parsing and cold-start scoring |

## Setup

```bash
npm install
cp .env.example .env.local   # then fill it in — see below
npm run dev
```

### Environment

| Variable | Required | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Already set for the JobMatch project |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | yes for ingestion | Supabase dashboard → Project Settings → API keys → `service_role`. Ingestion writes to the global `jobs` table and the cron route has no user session, so both need it. |
| `ANTHROPIC_API_KEY` | optional | Without it the app runs on the deterministic scorer and heuristic resume parser. Every LLM path is guarded. |
| `CRON_SECRET` | yes for cron | Any long random string; Vercel Cron sends it as a Bearer token. |

## Architecture

**`jobs` is a global table.** Listings are public, so they are stored once and deduped
across all tenants by a `fingerprint` (normalized company + title + location). Only the
service-role client writes to it. The per-user surface is `job_matches` — one row per
(user, job) carrying that user's score, reasoning, and feature signals.

**`decisions` is an append-only event log.** Nothing updates or deletes it; the learning
layer trains on the full history, and current feed status is derived by the `job_feed`
view (`applied` is sticky).

### Matching

Two stages, blended:

1. **Cold start** — a deterministic feature scorer (title, seniority, industry, location,
   remote fit, salary, company size, skills, recency), optionally refined by a Claude call
   that returns a score plus a short explanation. Declared deal-breakers apply a hard
   multiplicative penalty.
2. **Learned refinement** — every decision runs an online update over per-feature weights
   and per-token affinities. `applied` moves the model ~2.5× harder than `approve`, which
   moves it harder than `save`; `deny` pushes the other way.

```
final = coldStart × (1 − blend) + learned × blend
blend = 0.8 × n / (n + 6)      # n = decisions so far
```

The saturating blend means a handful of decisions visibly moves the feed while the learned
model never fully displaces the cold-start score. In practice a job resembling ones you've
applied to climbs from ~85 to ~95 over 25 decisions while unrelated listings stay flat.

`job_matches.signals` always stores the feature vector and each feature's contribution in
points, so the UI can show exactly why something matched.

### Ingestion

Pluggable adapters behind a registry. Adding another Greenhouse/Lever/Ashby company or
another API-key board is a **row in `job_sources`**, addable from Settings with no code.
Adding a whole new source *type* is a documented 3-step change — see
[docs/ADDING_A_SOURCE.md](docs/ADDING_A_SOURCE.md).

Scheduled by Vercel Cron every 6 hours (`vercel.json`), or on demand from
Settings → "Run ingestion now".

## Commands

```bash
npm run dev        # dev server on :3000
npm run build      # production build
npm run typecheck  # tsc --noEmit
npm test           # vitest
```

## Non-goals

No in-app application submission (Apply opens the original posting and logs the click).
No LinkedIn scraping — email-alert parsing only. No team/collaboration features.

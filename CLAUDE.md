@AGENTS.md

# JobMatch — build contract

Personal job-match webapp. Aggregates listings from many sources, learns what the
user wants, and shows each job with a match %.

**Every agent working in this repo builds against this document.** If something
here conflicts with your task prompt, this document wins — flag the conflict
rather than silently diverging.

## Stack

- Next.js **16** (App Router) + TypeScript + Tailwind **v4**, `src/` dir, `@/*` → `./src/*`
- Supabase: Postgres + Auth + RLS + Storage (project `zfqiaccclqtbfdupqmnn`)
- Vercel hosting, Vercel Cron for scheduled ingestion
- Claude API for resume parsing and cold-start scoring

Node v24 is on PATH. Use `npm`.

## Next.js 16 — read before writing route code

This is **not** the Next.js in your training data. Breaking changes that bite here:

- **Middleware is now Proxy.** The file is `src/proxy.ts`, exporting `proxy()`
  (named or default). There is no `middleware.ts`. Supabase's published SSR
  docs still say `middleware.ts` — translate them.
- **`cookies()` and `headers()` are async.** Always `await cookies()`.
- `params` and `searchParams` on pages are Promises — `await` them.
- Cache Components (`use cache`) are opt-in and **off**; this app is
  session-dependent and dynamic, so don't enable them.
- Full docs are on disk at `node_modules/next/dist/docs/01-app/`. Read the
  relevant page rather than guessing.

Tailwind v4: config is CSS-first in `src/app/globals.css` via `@import "tailwindcss"`.
There is no `tailwind.config.js` — don't create one.

## Non-negotiables

1. **Multi-tenant from day one.** Only one account exists today, but nothing may
   assume that. Never hardcode a user id. Every query against a user-owned table
   is scoped by `user_id`, and RLS enforces it server-side as well.
2. **`jobs` is a GLOBAL table.** Listings are public and deduped once across all
   tenants. It is written only by the service-role client (ingestion). The
   per-user surface is `job_matches` — one row per (user, job) with that user's
   score. Never add a `user_id` to `jobs`.
3. **`decisions` is an append-only event log.** Never update or delete rows; the
   learning layer trains on the full history. Current status is *derived* — read
   it from the `job_feed` view, never recompute it ad hoc. The one exception is
   a user deleting their account (Settings → Account, `delete_my_account()`),
   which removes all of that user's rows, decisions included, by cascade.
4. **Every LLM call is guarded.** `ANTHROPIC_API_KEY` may be absent. Any code
   path that calls Claude must check `isLlmEnabled()` first and fall back to the
   deterministic path. The app must be fully functional with no key.
5. **Types live in `src/lib/types.ts`.** Import from there. Do not redeclare
   domain shapes locally or widen them to `any`.

## Layout

```
src/
  proxy.ts                   session refresh (Next 16 "middleware")
  app/
    login/, signup/, auth/callback/   auth routes
    onboarding/, feed/, settings/     signed-in app
    api/cron/ingest/                  Vercel Cron entrypoint
  lib/
    types.ts                 shared domain types — source of truth
    db.ts                    generated Supabase database types
    supabase/
      client.ts              browser client
      server.ts              server client (user session, RLS applies)
      service.ts             service-role client (bypasses RLS — server only)
    ingestion/
      registry.ts            adapter registry — the extension point
      adapters/*.ts          one file per source type
      normalize.ts           shared normalization + fingerprint
      runner.ts              runs sources, dedupes, persists
    matching/
      features.ts            job + profile -> FeatureVector
      heuristic.ts           deterministic scorer
      llm.ts                 Claude cold-start scorer (guarded)
      learning.ts            online weight updates from decisions
      score.ts               orchestrates cold-start + learned blend
    resume/
      extract.ts             PDF/DOCX -> text
      parse.ts               text -> ResumeSignal (guarded LLM + fallback)
      tailor.ts              résumé tailor core (tailorResumeForUser), shared
    documents/
      docx.ts, pdf.ts        tailored résumé / cover letter -> .docx / .pdf, shared
  components/                shared UI
```

## Conventions

- **Server Components by default.** `'use client'` only where interactivity
  genuinely requires it (forms, tabs, filters).
- **Mutations are Server Actions** in `actions.ts` next to the page, not API
  routes. API routes are only for cron and webhooks.
- Supabase access: `@/lib/supabase/server` in Server Components/Actions,
  `@/lib/supabase/client` in Client Components, `@/lib/supabase/service` **only**
  in cron routes and ingestion.
- Tailwind utility classes only — no CSS modules, no styled-components.
- **The Resume Studio and the browser extension share code.** The tailor lives
  in `src/lib/resume/tailor.ts` (`studio/resume/actions.ts` wraps it) and the
  file builders in `src/lib/documents/docx.ts` and `pdf.ts` (`TailorClient`
  calls `buildResumeDocx`). Change the prompts or the document layout there, in
  one place, so both keep producing the same thing; don't copy them back into a
  page or component.
- **The privacy policy is part of the product.** `src/app/privacy/page.tsx`
  states what Weavio collects, what it sends to which service, and how long it
  keeps it. A change that collects something new, adds a third-party service,
  or changes retention updates that page (and `PRIVACY_UPDATED` in
  `src/lib/legal.ts`) in the same change. The policy promises users are told
  in the app *before* a change to what Weavio collects or who it shares it with,
  so announce it first with `PRIVACY_NOTICE` in `src/lib/legal.ts` and ship the
  change after. A new user-owned table references
  `auth.users` with `on delete cascade`, so Delete account keeps removing
  everything.
- **Schema changes follow `docs/MIGRATIONS.md`:** changes only through
  `apply_migration`, on staging first and live at release, the file named
  after the version live recorded, explicit
  grants, and `revoke ... from public, anon, authenticated` for
  service-role-only functions.
- Errors surface to the user; never swallow into an empty catch.
- No `any`. No non-null assertions on values that can genuinely be null.

## Branches, staging and releases

Work reaches users in batches, through a staging site. Full process in
`docs/STAGING.md`.

- **Branch from `staging` and open PRs into `staging`**, not `main`. `main` is
  what's live; it changes only through a release PR (`staging` into `main`).
- Every PR preview and the staging site run against the **staging database**
  (Supabase project `lkjdtlcksdbtwfsphofm`), never live. Test there.
- **Migrations go to staging first.** Apply them to live only when the release
  that needs them ships (`docs/MIGRATIONS.md`).
- **Privacy changes are batched per release:** one policy update, one
  `PRIVACY_UPDATED` date and one `PRIVACY_NOTICE`, and the notice reaches live
  ahead of the release that makes the change.

## Adding a job source

Adding another Greenhouse/Lever company or another API-key board needs **no
code** — it is a row in `job_sources`, written with the service role (the worker's
source registry, or SQL). Users can read sources but not write them; see
`docs/SECURITY.md`. Adding a new source
*type* is a 3-step change documented on the `JobSourceAdapter` interface in
`src/lib/types.ts`. Keep it that way: no adapter-specific branching outside
`src/lib/ingestion/adapters/`.

## Matching engine

Owned by the orchestrating agent — **do not modify `src/lib/matching/` unless
your task explicitly says so.** Two stages:

1. Cold start: heuristic feature scorer, optionally refined by a Claude call.
2. Learned refinement: each decision nudges per-feature weights and per-token
   affinities. `applied` is the strongest positive signal, then `approve`, then
   `save`; `deny` is negative.

Scores are `0-100` integers. `job_matches.signals` always carries the feature
vector and per-feature contributions so the UI can show "why this matched".

## Testing

`npm test` runs Vitest. Pure logic (features, heuristic scoring, learning
updates, normalization, fingerprinting) must have unit tests. Do not write tests
that hit the network or a live database.

## Commands

```
npm run dev        # dev server on :3000
npm run build      # production build — must pass before any deploy
npm run typecheck  # tsc --noEmit
npm test           # vitest
```

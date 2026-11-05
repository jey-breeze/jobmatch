# Staging and releases

Changes are built and tested on a staging site, then reach users together in
one release. That keeps live stable and means one privacy update and one deploy
per batch instead of one per PR.

## What exists

| | Live | Staging |
|---|---|---|
| Git branch | `main` | `staging` |
| Site | https://weavio.app | https://jobmatch-git-staging-jesses-projects-178a544b.vercel.app |
| Database (Supabase) | `zfqiaccclqtbfdupqmnn` | `lkjdtlcksdbtwfsphofm` ("Weavio Staging") |
| Who can open it | everyone | Vercel team members only (Vercel's login wall) |
| Vercel settings | Production | Preview, plus `NEXT_PUBLIC_SITE_URL` scoped to the `staging` branch |

Every PR preview also runs against the staging database, so any preview link
works for testing, not just the staging site.

Staging holds no real users. Sign up there with your own email; accounts on live
don't exist on staging and the other way round.

## Day to day

1. Branch from `staging` (`git switch -c my-change origin/staging`).
2. If the change needs a schema change, apply it to the **staging** database
   and commit the file (`docs/MIGRATIONS.md`, "Staging first, live at release").
3. Open the PR **into `staging`**. Test on its preview link.
4. Merge. The staging site redeploys in a couple of minutes. Test there again,
   together with everything else waiting to ship.

## Releasing

When the batch on staging is tested and ready:

1. **Privacy check.** List what the batch changes about data: anything newly
   collected, a new outside service, a change to how long something is kept.
   If anything does, the policy promises users hear about it first:
   - write the whole batch's policy changes once, in `src/app/privacy/page.tsx`,
     with one new `PRIVACY_UPDATED` date;
   - ship one `PRIVACY_NOTICE` (`src/lib/legal.ts`) to live **ahead of** the
     release, as its own small PR into `main`, and let it run for the notice
     period before the release goes out.
2. **Open the release PR**, `staging` into `main`. Its description lists every
   PR in the batch.
3. **Apply pending migrations to live**, then rename those files to live's
   versions in the release PR (`docs/MIGRATIONS.md`).
4. **Merge.** Vercel deploys live.
5. **Check live** right after the deploy: sign in, open the feed, and walk
   whatever the batch changed.

## Urgent fixes

A fix that can't wait for the next release branches from `main` and goes into
`main` directly. Afterwards, merge `main` into `staging` so staging doesn't
lose it.

## Staging's data

- **Schema:** built from `supabase/migrations/`. Compare it with live using
  `supabase/checks/schema-fingerprint.sql` after anything unusual.
- **Jobs:** the daily job collection writes to live only. To fill or refresh
  staging, run the **Copy jobs to staging** workflow in GitHub Actions. It
  copies the global job sources, companies and the newest open jobs (5,000 by
  default) and never touches user data. It needs the repository secrets
  `STAGING_SUPABASE_URL` and `STAGING_SUPABASE_SERVICE_ROLE_KEY`.
- **Scores:** Vercel Cron only runs on live, so staging scores jobs when you
  open the feed.

## Staging's sign-in settings

Set in the staging project's Supabase dashboard, under Authentication:

- **Site URL:** the staging site address above.
- **Redirect URLs:** `https://jobmatch-git-*-jesses-projects-178a544b.vercel.app/**`
  (staging and every preview) and `http://localhost:3000/**`.
- **Confirm email:** off, so test sign-ups work without an inbox.
- **Google sign-in:** off until it needs testing. Turning it on means adding the
  staging callback (`https://lkjdtlcksdbtwfsphofm.supabase.co/auth/v1/callback`)
  to the Google Cloud OAuth client.

## Costs

The staging database is a second Supabase project, about $10 a month. The
staging site uses Vercel's preview deployments, which the plan already covers.

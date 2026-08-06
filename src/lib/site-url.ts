/**
 * Absolute base URL for links that leave the app and come back — currently the
 * magic-link email callback.
 *
 * `NEXT_PUBLIC_SITE_URL` is inlined at build time, so a deployment built before
 * its real URL was known would bake in `http://localhost:3000` and send users
 * there from their email. Vercel injects the deployment URL automatically, so
 * prefer that and treat a localhost value as "not configured" in production.
 */
export function getSiteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const isLocal = !configured || /localhost|127\.0\.0\.1/.test(configured);

  if (configured && !isLocal) return configured.replace(/\/$/, '');

  // Set by Vercel on every deployment; the production one is stable across builds.
  const production = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (production) return `https://${production}`;

  const deployment = process.env.VERCEL_URL;
  if (deployment) return `https://${deployment}`;

  return configured || 'http://localhost:3000';
}

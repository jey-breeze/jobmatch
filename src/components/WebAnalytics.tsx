'use client';

import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next';

/**
 * Vercel Web Analytics: cookieless page-view counts (page, referrer, country,
 * device). See the privacy policy's "How you use Weavio" and processors list.
 *
 * Only the path is sent. Query strings and fragments are dropped because they
 * can carry things that aren't page names: job and application ids, the
 * one-time sign-in code on /auth/callback, error text, and the tokens some
 * Supabase email links put after the #.
 */
export function stripToPath(event: BeforeSendEvent): BeforeSendEvent {
  const url = new URL(event.url);
  return { ...event, url: `${url.origin}${url.pathname}` };
}

export function WebAnalytics() {
  return <Analytics beforeSend={stripToPath} />;
}

import 'server-only';

import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import type { AnalyticsEvent, EventProps } from './events';

/**
 * Recording one product event.
 *
 * ## Why there is a seam here
 *
 * Every call site names an event and its props and nothing else. Where those
 * land is this file's business alone, so moving the high-volume events to a
 * hosted tool later — or fanning out to both — is a change to `sinks` and to
 * nothing else. The decision about where analytics lives does not have to be
 * made now, and making it cheap to change later is worth more than making it
 * correctly today with one user's worth of evidence.
 *
 * ## Why it never throws
 *
 * A page must not fail because a metric could not be written. That is the one
 * place swallowing is right — but it still reports. We just spent a day on a
 * bug that hid because a failure degraded quietly, so a failed write logs with
 * the event name and the reason, every time.
 */

const SESSION_COOKIE = 'weave_sid';
/** A session ends after this much inactivity. Long enough that reading a feed
 *  and coming back after lunch is one visit, short enough to mean something. */
const SESSION_IDLE_MINUTES = 30;

/**
 * The current session id, minted on first use.
 *
 * Sessions are a cookie rather than a derived window over event timestamps so
 * that a session exists before any event does — the first event of a visit
 * needs an id too, and deriving one after the fact would leave it stranded.
 */
export async function sessionId(): Promise<string> {
  const jar = await cookies();
  const existing = jar.get(SESSION_COOKIE)?.value;
  if (existing) return existing;

  const fresh = crypto.randomUUID();
  try {
    jar.set(SESSION_COOKIE, fresh, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: SESSION_IDLE_MINUTES * 60,
    });
  } catch {
    // Server Components cannot set cookies; only Actions and Route Handlers
    // can. A read-only render still gets a usable id for this request, and
    // the next Action call persists one.
  }
  return fresh;
}

export async function track<E extends AnalyticsEvent>(
  name: E,
  props: EventProps[E],
): Promise<void> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    // Anonymous events are not accepted yet — signup is open, so an
    // unauthenticated write path is unmetered. Drop rather than queue.
    if (!user) return;

    const { error } = await supabase.from('events').insert({
      user_id: user.id,
      session_id: await sessionId(),
      name,
      props: props as never,
    });

    if (error) {
      console.error(`[analytics] ${name} not recorded: ${error.code ?? ''} ${error.message}`);
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    console.error(`[analytics] ${name} threw: ${detail}`);
  }
}

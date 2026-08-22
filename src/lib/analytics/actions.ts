'use server';

import { track } from './track';
import { isAnalyticsEvent, type AnalyticsEvent, type EventProps } from './events';

/**
 * The client's way in. Client components cannot call `track` directly — it
 * reaches the database and the cookie jar — so this is the one crossing.
 *
 * The name is re-checked here even though the client is typed. A Server Action
 * is a public HTTP endpoint: anything on the internet can post to it, and the
 * types that make the call site safe are gone by the time the request lands.
 */
export async function trackFromClient(name: string, props: unknown): Promise<void> {
  if (!isAnalyticsEvent(name)) {
    console.error(`[analytics] refused unknown event from client: ${name}`);
    return;
  }
  if (props !== null && typeof props !== 'object') {
    console.error(`[analytics] refused non-object props for ${name}`);
    return;
  }
  await track(name as AnalyticsEvent, (props ?? {}) as EventProps[AnalyticsEvent]);
}

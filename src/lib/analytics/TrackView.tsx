'use client';

import { useEffect, useRef } from 'react';
import { useTrack } from './useTrack';
import type { AnalyticsEvent, EventProps } from './events';

/**
 * Records one event when a server-rendered page appears. Renders nothing.
 *
 * A Server Component cannot record a view itself: it can reach the database,
 * but it cannot set the session cookie, and work it does not await is frozen
 * when the response is sent. Mounting a client effect gives the write a place
 * to run and a request that is allowed to set the cookie — the same reason
 * `WarmPostings` exists.
 *
 * `key` matters at the call site: React keeps this mounted across a filter or
 * tab change, so pass a key that varies with what is being viewed or the
 * second view will not record.
 */
export function TrackView<E extends AnalyticsEvent>({
  event,
  props,
}: {
  event: E;
  props: EventProps[E];
}) {
  const track = useTrack();
  const fired = useRef(false);

  useEffect(() => {
    if (fired.current) return;
    fired.current = true;
    track(event, props);
  }, [track, event, props]);

  return null;
}

'use client';

import { useCallback } from 'react';
import { trackFromClient } from './actions';
import type { AnalyticsEvent, EventProps } from './events';

/**
 * Fire-and-forget tracking from a client component.
 *
 * Deliberately returns void rather than a promise: a caller that awaited this
 * would put a network round-trip in front of the interaction it is measuring,
 * which is how analytics ends up making a product feel slow.
 */
export function useTrack() {
  return useCallback(<E extends AnalyticsEvent>(name: E, props: EventProps[E]): void => {
    void trackFromClient(name, props).catch((err: unknown) => {
      console.error(`[analytics] ${name} failed from client`, err);
    });
  }, []);
}

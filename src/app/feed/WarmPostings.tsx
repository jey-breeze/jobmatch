'use client';

import { useEffect, useRef } from 'react';
import { warmPostings } from './synopsis-actions';

/**
 * Kicks off reading the descriptions of the jobs on this page.
 *
 * Renders nothing. It exists because a server component cannot start work it
 * does not await — the function is frozen once the response is sent, and
 * unawaited promises die with it. A client effect calling one server action
 * gives that work somewhere to run, and the reader waits for none of it: the
 * page is interactive before this fires.
 *
 * Fires once per page of ids. Paging or re-selecting does not re-fire, and the
 * action itself only reads jobs with no synopsis, so a revisit is free.
 */
export function WarmPostings({ jobIds }: { jobIds: string[] }) {
  const done = useRef('');

  useEffect(() => {
    const key = jobIds.join(',');
    if (key === '' || done.current === key) return;
    done.current = key;
    // Failure is silent by design: the card generates on demand if this never
    // landed, so a warm-up that fails costs latency, not correctness.
    void warmPostings(jobIds).catch(() => {});
  }, [jobIds]);

  return null;
}

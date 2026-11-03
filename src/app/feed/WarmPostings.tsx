'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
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
  const router = useRouter();

  useEffect(() => {
    const key = jobIds.join(',');
    if (key === '' || done.current === key) return;
    done.current = key;
    // The card can still generate on demand, so a failure here costs latency
    // rather than correctness — but it is reported either way. Swallowing it
    // is what let a denied budget claim look like an already-read page for
    // days: nothing was ever read and nothing anywhere said so.
    void warmPostings(jobIds).then(
      (result) => {
        // The page was rendered with scores from before these postings were
        // read. If the rescore changed any, refresh so the numbers and the
        // order on screen are current. The same ids come back, so `done`
        // keeps this from firing again.
        if ((result.rescored ?? 0) > 0) router.refresh();
        if (result.error) {
          console.error(`[warm] ${result.skipped ?? 'partial'}: ${result.error}`);
        } else if (result.skipped === 'daily-cap-reached') {
          console.info('[warm] daily reading cap reached; cards will show facts only');
        }
      },
      (err: unknown) => {
        console.error('[warm] request failed', err);
      },
    );
  }, [jobIds, router]);

  return null;
}

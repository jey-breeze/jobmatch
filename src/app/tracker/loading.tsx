import { ZoneBubble } from '@/components/ZoneBubble';
import { APPLICATION_STAGES } from '@/lib/types';
import { STAGE_LABELS } from './board';

/**
 * Column bubbles and card chrome render immediately; only the contents pulse,
 * so the board does not change shape when the data lands. Pulse, never a
 * shimmer sweep.
 */
export default function TrackerLoading() {
  return (
    <div aria-busy="true" aria-label="Loading your tracker">
      <div className="mb-1 h-6 w-32 rounded-md bg-skeleton jd-skeleton" />
      <div className="mb-5 h-3 w-[46%] rounded-md bg-skeleton jd-skeleton" />
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {APPLICATION_STAGES.map((stage) => (
          <ZoneBubble key={stage} label={STAGE_LABELS[stage]} quiet={stage === 'closed'}>
            {[0, 1].map((i) => (
              <div key={i} className="overflow-hidden rounded-[11px] border border-border bg-surface">
                <div className="px-[13px] py-3">
                  <div className="h-[11px] w-[86%] rounded bg-skeleton jd-skeleton" />
                  <div className="mt-2 h-[9px] w-[62%] rounded bg-skeleton jd-skeleton" />
                  <div className="mt-2 h-2 w-[40%] rounded bg-skeleton jd-skeleton" />
                </div>
                <div className="border-t border-hairline bg-tile px-[13px] py-[9px]">
                  <div className="h-[9px] w-[70%] rounded bg-skeleton jd-skeleton" />
                </div>
              </div>
            ))}
          </ZoneBubble>
        ))}
      </div>
    </div>
  );
}

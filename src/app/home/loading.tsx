import { ZoneBubble } from '@/components/ZoneBubble';

/**
 * Route-level loading state.
 *
 * Zone bubbles, headers and card chrome render immediately; only the contents
 * pulse, so the page does not change shape when the data lands. Pulse, never a
 * shimmer sweep — a sweep animates as though tracking progress, and this
 * arrives in one response with nothing to track.
 */
export default function HomeLoading() {
  return (
    <div className="mx-auto w-full max-w-[760px]" aria-busy="true" aria-label="Loading your day">
      <Block className="h-[22px] w-[42%] rounded-md" />
      <Block className="mb-5 mt-2 h-[13px] w-[58%] rounded-md" />

      <div className="flex flex-col gap-3.5">
        <ZoneBubble label="Today's queue">
          <div className="rounded-[11px] border border-border bg-surface p-5">
            <div className="flex flex-col gap-5 md:flex-row md:gap-[22px]">
              <div className="min-w-0 flex-1">
                <Block className="h-[19px] w-[64%] rounded-md" />
                <Block className="mt-2 h-3 w-full rounded-md" />
                <Block className="mt-1.5 h-3 w-[82%] rounded-md" />
                <Block className="mt-3.5 h-[38px] w-[128px] rounded-[11px]" />
              </div>
              <div className="min-w-0 flex-1 border-t border-hairline pt-4 md:border-l md:border-t-0 md:pl-5 md:pt-0">
                {['86%', '72%', '78%'].map((w) => (
                  <Block key={w} className="my-[7px] h-3 rounded-md" style={{ width: w }} />
                ))}
              </div>
            </div>
          </div>
        </ZoneBubble>

        <ZoneBubble label="Your search" quiet>
          <div className="grid grid-cols-2 gap-[9px] md:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Block key={i} className="h-[62px] rounded-[11px]" />
            ))}
          </div>
        </ZoneBubble>
      </div>
    </div>
  );
}

function Block({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <div className={`jd-skeleton bg-skeleton ${className ?? ''}`} style={style} />;
}

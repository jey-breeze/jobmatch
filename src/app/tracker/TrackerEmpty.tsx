import Link from 'next/link';

/**
 * First run. The five bubbles still render above this, labelled and empty, so
 * the board's shape is visible before there is anything in it — the panel
 * explains what will fill them rather than apologising for the emptiness.
 */
export function TrackerEmpty() {
  return (
    <div className="mt-3.5 rounded-[14px] border border-dashed border-border bg-surface/40 px-5 py-6">
      <h2 className="m-0 text-sm font-bold">Your board is empty</h2>
      <p className="m-0 mt-1.5 max-w-[52ch] text-[13px] leading-[1.5] text-muted [text-wrap:pretty]">
        Save a role from the feed and it lands in Saved. Move it to Applied and the follow-up clock
        starts.
      </p>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Link
          href="/feed"
          className="rounded-[11px] bg-accent-strong px-[18px] py-2.5 text-[13.5px] font-bold text-accent-fg transition-colors duration-140 hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Browse the feed
        </Link>
      </div>
    </div>
  );
}

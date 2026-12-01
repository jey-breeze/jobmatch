import Link from 'next/link';
import { WeaveMark } from '@/components/WeaveMark';

/**
 * Home's suggestion to add the browser extension, with the store button for
 * this browser (HomeNudges picks it, and only once a listing exists).
 */
export function ExtensionBanner({
  store,
  onNotNow,
}: {
  store: { url: string; label: string };
  onNotNow: () => void;
}) {
  return (
    <section
      aria-label="Get the Weavio extension"
      className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-[14px] border border-border bg-surface py-[14px] pl-[18px] pr-[14px]"
    >
      <div className="hidden h-[52px] w-[52px] shrink-0 place-items-center rounded-[12px] border border-border bg-background sm:grid">
        <WeaveMark size={30} />
      </div>
      <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
        <h2 className="m-0 text-[15px] font-bold tracking-[-0.01em]">Save jobs from any site</h2>
        <p className="m-0 mt-[3px] max-w-[56ch] text-[13px] leading-[1.5] text-muted [text-wrap:pretty]">
          The Weavio extension opens beside job postings on LinkedIn, Indeed and company sites. One click saves the
          job here with its match score, and it can fill in the application.{' '}
          <Link href="/extension" className="font-semibold text-accent-dark underline-offset-2 hover:underline">
            See what it does
          </Link>
        </p>
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onNotNow}
          className="rounded-[3px] text-[13px] font-semibold text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Not now
        </button>
        <a
          href={store.url}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-[10px] bg-[linear-gradient(180deg,var(--accent-strong),var(--accent-dark))] px-[16px] py-[8px] text-[13.5px] font-bold text-accent-fg shadow-[0_1px_2px_rgba(42,35,32,.15)] transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          {store.label}
        </a>
      </div>
    </section>
  );
}

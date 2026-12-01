import Image from 'next/image';
import Link from 'next/link';
import type { StoreUrls } from '@/lib/ext/browser-label';
import { InstallButton } from './InstallButton';

/** Job sites the extension reads without asking (extension/src/sites.ts), by the names people know. */
const SITES = [
  'LinkedIn',
  'Indeed',
  'Glassdoor',
  'ZipRecruiter',
  'Wellfound',
  'USAJOBS',
  'Greenhouse',
  'Lever',
  'Ashby',
  'Workday',
  'SmartRecruiters',
  'iCIMS',
  'Jobvite',
  'BambooHR',
  'Workable',
  'Taleo',
  'Rippling',
  'Paylocity',
  'UKG',
];

/** Saving is the hero; these two follow it, each beside its own screenshot. */
const FEATURES = [
  {
    image: '/extension/tailor.png',
    title: 'Tailor your résumé on the spot',
    body: 'Weavio writes a version of your résumé for the job you’re looking at, as a PDF or Word file. One more click attaches it to the application on the page.',
    alt: 'The side panel with a tailored résumé ready to attach to the application',
  },
  {
    image: '/extension/fill.png',
    title: 'Fill in the application for you',
    body: 'Your name, contact details, location and eligibility answers go into the form. Anything Weavio isn’t sure of is left for you, and you always check and submit it yourself.',
    alt: 'An application form filled in by the extension, with the fields it filled listed in the panel',
  },
];

/**
 * The extension page's content (src/app/extension/page.tsx loads the data).
 * `connected` is how many browsers this person has connected; `error` says
 * that count couldn't be read.
 */
export function ExtensionOverview({
  stores,
  connected,
  error,
}: {
  stores: StoreUrls;
  connected: number;
  error: string | null;
}) {
  return (
    <div className="mx-auto w-full max-w-[880px] pb-16">
      <section className="grid items-center gap-8 md:grid-cols-[1fr_1.05fr]">
        <div>
          <p className="m-0 mb-2 text-[12px] font-bold uppercase tracking-[0.08em] text-accent-dark">
            Browser extension
          </p>
          <h1 className="m-0 text-[30px] font-bold leading-[1.15] tracking-[-0.02em] [text-wrap:balance]">
            Bring Weavio to every job site
          </h1>
          <p className="m-0 mt-3 max-w-[46ch] text-[14.5px] leading-[1.6] text-muted [text-wrap:pretty]">
            The Weavio extension opens beside any job posting and stays open as you browse. It shows how
            well the job fits you, and one click saves it to your feed and tracker. No copying and pasting.
          </p>
          <div className="mt-5">
            {error ? (
              <p className="m-0 mb-3 text-[12.5px] text-danger">
                Couldn&rsquo;t check your connected browsers: {error}
              </p>
            ) : connected > 0 ? (
              <p className="m-0 mb-3 text-[13px] font-semibold text-success">
                Connected in {connected === 1 ? '1 browser' : `${connected} browsers`}.{' '}
                <Link href="/settings/extension" className="font-semibold text-accent-dark underline-offset-2 hover:underline">
                  Manage
                </Link>
              </p>
            ) : null}
            <InstallButton stores={stores} />
          </div>
        </div>
        <Image
          src="/extension/save.png"
          width={700}
          height={736}
          priority
          alt="The Weavio side panel open beside a job posting"
          className="h-auto w-full rounded-[14px] border border-border shadow-[0_10px_30px_-12px_rgba(60,40,20,.25)]"
        />
      </section>

      <section aria-label="What it does" className="mt-14 flex flex-col gap-12">
        {FEATURES.map((f, i) => (
          <div key={f.title} className="grid items-center gap-8 md:grid-cols-2">
            <div className={i % 2 === 1 ? 'md:order-last' : undefined}>
              <Image
                src={f.image}
                width={700}
                height={736}
                alt={f.alt}
                className="h-auto w-full rounded-[14px] border border-border shadow-[0_10px_30px_-12px_rgba(60,40,20,.25)]"
              />
            </div>
            <div>
              <h2 className="m-0 text-[22px] font-bold tracking-[-0.015em] [text-wrap:balance]">{f.title}</h2>
              <p className="m-0 mt-2 max-w-[44ch] text-[14px] leading-[1.6] text-muted [text-wrap:pretty]">{f.body}</p>
            </div>
          </div>
        ))}
      </section>

      <section className="mt-12 grid gap-8 md:grid-cols-2">
        <div aria-labelledby="where">
          <h2 id="where" className="m-0 mb-3 text-[17px] font-bold tracking-[-0.01em]">
            Where it works
          </h2>
          <p className="m-0 mb-3 text-[13px] leading-[1.55] text-muted [text-wrap:pretty]">
            It reads jobs on these sites from the start. On a company&rsquo;s own careers page, one click in the
            panel lets it read that site too.
          </p>
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
            {SITES.map((site) => (
              <li
                key={site}
                className="rounded-full border border-border bg-surface px-2.5 py-1 text-[12px] font-semibold text-ink-2"
              >
                {site}
              </li>
            ))}
          </ul>
        </div>
        <div aria-labelledby="privacy">
          <h2 id="privacy" className="m-0 mb-3 text-[17px] font-bold tracking-[-0.01em]">
            Your privacy
          </h2>
          <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[13px] leading-[1.55] text-muted">
            <li>It reads a page only while its panel is open, and only to show you the job.</li>
            <li>Nothing from a page is sent to Weavio until you press Save.</li>
            <li>It keeps no record of the pages you visit and can&rsquo;t see your browsing history.</li>
            <li>It never submits a form, and never fills in passwords or payment details.</li>
          </ul>
          <Link
            href="/privacy#extension"
            className="mt-3 inline-block text-[13px] font-semibold text-accent-dark underline-offset-2 hover:underline"
          >
            Read the privacy policy
          </Link>
        </div>
      </section>

      <section aria-labelledby="after" className="mt-12 rounded-[14px] border border-border bg-surface px-[18px] py-[16px]">
        <h2 id="after" className="m-0 mb-3 text-[16px] font-bold tracking-[-0.01em]">
          After you add it
        </h2>
        <ol className="m-0 flex list-decimal flex-col gap-1.5 pl-5 text-[13px] leading-[1.55] text-muted">
          <li>Pin it: click the puzzle piece in your browser&rsquo;s toolbar, then the pin next to Weavio.</li>
          <li>Click the Weavio icon to open the panel.</li>
          <li>
            Click <b className="font-semibold text-foreground">Connect with Weavio</b>. If you&rsquo;re signed in here, it
            takes one click.
          </li>
        </ol>
      </section>
    </div>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';
import { WeaveMark } from '@/components/WeaveMark';
import { Wordmark } from '@/components/Wordmark';
import { OPERATORS, PRIVACY_UPDATED, privacyContactEmail } from '@/lib/legal';

/**
 * The privacy policy for the Weavio site and browser extension (extension
 * build plan, Step 4.2). Public: listed in the proxy's public paths, and the
 * URL the extension's store listings give.
 *
 * Every statement here was checked against the code and database when
 * written. When a feature changes what Weavio collects, sends, or keeps,
 * change this page and PRIVACY_UPDATED in src/lib/legal.ts with it. If it
 * changes what Weavio collects or who it shares it with, announce it first
 * with PRIVACY_NOTICE in the same file, as "Changes to this policy" promises.
 */

export const metadata: Metadata = {
  title: 'Privacy policy · Weavio',
  description: 'What Weavio and the Weavio browser extension collect, why, who processes it, and how to delete it.',
};

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-6">
      <h2 className="m-0 mb-2 text-[17px] font-bold tracking-[-0.01em] text-balance">{title}</h2>
      <div className="space-y-2.5 text-[14.5px] leading-[1.6]">{children}</div>
    </section>
  );
}

function List({ children }: { children: React.ReactNode }) {
  return <ul className="list-disc space-y-1.5 pl-5 marker:text-muted">{children}</ul>;
}

const A = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} className="font-semibold text-accent-dark hover:underline" rel="noopener noreferrer" target="_blank">
    {children}
  </a>
);

export default function PrivacyPage() {
  const contact = privacyContactEmail();
  const reach = contact ? (
    <a href={`mailto:${contact}`} className="font-semibold text-accent-dark hover:underline">
      {contact}
    </a>
  ) : (
    <span className="font-semibold">the contact address below</span>
  );

  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto w-full max-w-[720px] px-5 py-6 sm:px-8 sm:py-9">
        <nav className="mb-9 flex items-center gap-2.5">
          <Link href="/" className="flex items-center gap-2.5">
            <WeaveMark size={26} />
            <Wordmark className="text-[28px]" />
          </Link>
        </nav>

        <header className="mb-8">
          <h1 className="m-0 text-[30px] font-bold leading-[1.1] tracking-[-0.02em] sm:text-[36px]">Privacy policy</h1>
          <p className="mt-2 text-[13px] text-muted">Last updated {PRIVACY_UPDATED}</p>
          <p className="mt-4 text-[15px] leading-[1.6] text-pretty">
            Weavio is a job search app run by {OPERATORS}. This policy covers the Weavio website and the
            Weavio browser extension: what they collect, why, who helps process it, how long it&rsquo;s
            kept, and how to delete it. The short version: Weavio uses your information to run your job
            search and nothing else. It doesn&rsquo;t sell it, show you ads, or share it for anyone
            else&rsquo;s marketing.
          </p>
        </header>

        <div className="space-y-8">
          <Section id="collect" title="What Weavio collects">
            <p>
              <span className="font-semibold">Your account.</span> Your email address and name. If you
              sign in with a password, it&rsquo;s handled by our sign-in provider and stored only as a
              one-way hash; Weavio never sees it. If you sign in with Google, Google tells Weavio your name
              and email address.
            </p>
            <p>
              <span className="font-semibold">What you give Weavio.</span>
            </p>
            <List>
              <li>Your resume file, its text, and the details Weavio reads from it (roles, skills, experience).</li>
              <li>
                Weavio&rsquo;s check of your resume against each of your top jobs&rsquo; requirements: met,
                not met or unclear, with the short line of your resume it relied on.
              </li>
              <li>Your job preferences: titles, seniority, locations, remote work, pay, company size, industries and dealbreakers.</li>
              <li>
                What you do with jobs: save, apply, pass (with the reason, if you choose one), and the
                stages on your tracker, with any notes.
              </li>
              <li>
                Jobs you save from a page or add yourself: the title, company, location, link and
                description, including any you type in or correct. Only you see a job saved this way.
              </li>
              <li>
                Your dream companies: up to 10 companies you&rsquo;d most like to work for, including the
                names of any you&rsquo;ve asked Weavio to start tracking. Weavio uses them to put those
                companies&rsquo; jobs first and point out new ones. Checking a company&rsquo;s job board
                tells the company nothing about you, and the list is never shared with them.
              </li>
              <li>
                Contacts you add to your network: names, companies, roles, email addresses, LinkedIn
                links and your notes. These are about other people, so only add what you have reason to keep.
              </li>
              <li>
                Your application details, for filling in forms: name, preferred name, pronouns, email,
                phone, city, region, country, postal code, profile links, and your answers on work
                authorization, sponsorship and relocation. Your sponsorship answer is also used to mark,
                on your own job cards, whether each posting sponsors visas. Weavio doesn&rsquo;t send it to
                an AI service; it leaves your account only when the extension fills it in on an
                application form you&rsquo;re completing. Weavio doesn&rsquo;t store answers to
                voluntary questions about gender, race, veteran status or disability; it only
                remembers whether you want &ldquo;I don&rsquo;t wish to answer&rdquo; chosen for you.
              </li>
              <li>Documents Weavio writes for you, such as tailored resumes and cover letters.</li>
              <li>
                Interview practice: the questions, your answers as text, and the feedback. If you answer
                out loud, your recording is sent to be transcribed and isn&rsquo;t kept; the transcript is.
              </li>
            </List>
            <p>
              <span className="font-semibold">How you use Weavio.</span> A record of actions in the app
              (for example, finishing an onboarding step or opening settings), tied to your account and
              kept for 90 days. It holds ids, counts and timings, not your resume, job text or email.
              Weavio also counts its AI requests per account per day and extension requests per hour, to
              cap costs and stop abuse.
            </p>
            <p>
              <span className="font-semibold">Page visits.</span> Weavio counts visits to its pages with
              Vercel Web Analytics: the page&rsquo;s address (without anything after a ? or #), the site
              that sent you, your country, and your browser, operating system and device type. It uses no
              cookies and isn&rsquo;t tied to your account. Vercel tells visits apart with a code made
              from your connection that it discards within a day.
            </p>
            <p>
              <span className="font-semibold">Cookies.</span> Weavio sets cookies to keep you signed in
              and to remember your light or dark theme and your time zone. There are no advertising or
              third-party analytics cookies.
            </p>
            <p>
              <span className="font-semibold">Jobs you open to apply.</span> When you open a posting to
              apply, Weavio keeps its title and company in your browser for up to 7 days so it can ask
              whether you applied. That list stays on your device, and answering the question removes
              the job from it.
            </p>
          </Section>

          <Section id="extension" title="The browser extension">
            <p>
              In Chrome and Edge, the extension opens in your browser&rsquo;s side panel, which stays open
              as you move between tabs. While the panel is open, it reads the job page in front of you so
              it can show you the job: on job sites such as Greenhouse, Lever, Ashby, Workday, LinkedIn and
              Indeed, and on other sites only if you allow that from the panel, where you can also turn it
              off. That reading happens in your browser. Nothing from a page is sent to Weavio until you
              press Save, and the extension keeps no record of the pages you look at. With the panel
              closed, it does nothing. In Firefox, the extension does nothing on a page until you click its
              icon there. It can&rsquo;t see your browsing history.
            </p>
            <List>
              <li>
                <span className="font-semibold">Saving a job.</span> When you click Save, the extension
                sends Weavio the page&rsquo;s address, title, visible text and any structured job data on
                it, and any title, company or location you corrected in the panel. Weavio reads the job from that and adds it to your feed; a job saved this way is visible
                only to you. If the job is on a hiring platform Weavio recognizes (such as Greenhouse,
                Lever, Ashby or Workday), Weavio may fetch that job&rsquo;s public listing from the
                platform, and may add the employer&rsquo;s public job board to the listings Weavio
                gathers for everyone. That record doesn&rsquo;t mention you.
              </li>
              <li>
                <span className="font-semibold">Tailoring a resume.</span> The extension asks Weavio for a
                resume tailored to a job you saved, and keeps the file in your browser until you close it.
                If you choose to put it on the page, it stays there until you attach it, download it or
                leave.
              </li>
              <li>
                <span className="font-semibold">Filling in an application.</span> When you click Fill in
                my details, the extension gets your application details from Weavio and types them into
                the form in your browser. Weavio doesn&rsquo;t send them to the site; the site receives
                them only if you submit the form yourself. The extension never fills in passwords, payment
                details or ID numbers, and never submits a form.
              </li>
              <li>
                <span className="font-semibold">Connecting.</span> Each browser you connect gets its own
                token, kept in the extension&rsquo;s storage. Weavio keeps only a hash of it and when it was
                last used. Disconnect a browser any time in Settings &rarr; Extension.
              </li>
            </List>
            <p>
              The use of information received from the extension adheres to the{' '}
              <A href="https://developer.chrome.com/docs/webstore/program-policies/user-data-faq">
                Chrome Web Store User Data Policy
              </A>
              , including the Limited Use requirements.
            </p>
          </Section>

          <Section id="use" title="How Weavio uses it">
            <p>
              To run the features you use: finding and scoring jobs against your resume and preferences,
              learning from your decisions, tracking applications, writing tailored documents, interview
              practice, and filling in forms. Also to keep Weavio working and secure: fixing errors,
              preventing abuse, and capping costs.
            </p>
            <p>
              Weavio doesn&rsquo;t sell your information, use it for advertising, or use it to train AI
              models. Your decisions tune the ranking of your own feed, and no one else&rsquo;s. People at Weavio look at account data only to fix a problem you&rsquo;ve reported, to
              keep the service secure, or when the law requires it.
            </p>
          </Section>

          <Section id="processors" title="Who processes it for Weavio">
            <p>
              Weavio relies on these services. Each receives only what its part needs, and handles it under
              its own terms and privacy policy.
            </p>
            <List>
              <li>
                <span className="font-semibold">Supabase</span>: the database, sign-in and file storage,
                hosted in the United States (AWS, us-east-1).
              </li>
              <li>
                <span className="font-semibold">Vercel</span>: hosts the website and the extension&rsquo;s
                API, keeps short-lived request logs, and counts page visits.
              </li>
              <li>
                <span className="font-semibold">Anthropic</span> (Claude): reads resumes, scores and
                summarizes jobs, checks your resume against what a job asks for, reads pages you save with
                the extension, writes tailored resumes and cover letters, and runs interview practice. It
                receives the text each task needs, such as your resume and a job description.
              </li>
              <li>
                <span className="font-semibold">Groq</span>: for spoken interview practice only. It turns
                your recorded answers into text.
              </li>
              <li>
                <span className="font-semibold">Deepgram</span>: for spoken interview practice only. It
                reads the interviewer&rsquo;s questions aloud and never receives your voice.
              </li>
              <li>
                <span className="font-semibold">Google</span>: only if you sign in with Google.
              </li>
            </List>
            <p>
              Weavio also fetches public job listings from job boards and hiring platforms. Those requests
              carry nothing about you.
            </p>
          </Section>

          <Section id="keep" title="How long Weavio keeps it">
            <p>
              Your information stays until you delete it or your account. The record of actions in the app
              is deleted after 90 days. When you delete your account, everything in it is deleted at once;
              copies in database backups are gone within 7 days, and request logs expire on their own.
              Page visit counts aren&rsquo;t tied to your account, so there is nothing of yours in them to
              delete.
            </p>
          </Section>

          <Section id="choices" title="Your choices">
            <List>
              <li>See and change your profile, resume, preferences and application details in Settings.</li>
              <li>Add or remove dream companies in Settings &rarr; Profile.</li>
              <li>Disconnect any browser from the extension in Settings &rarr; Extension.</li>
              <li>
                Delete your account, and everything in it, in Settings &rarr; Account. It takes effect
                immediately and can&rsquo;t be undone.
              </li>
              <li>
                For a copy of your information, or anything else about your privacy, write to {reach}.
                Depending on where you live, the law may give you rights to access, correct, delete or move
                your information; Weavio honors those requests for everyone.
              </li>
            </List>
          </Section>

          <Section id="security" title="Security">
            <p>
              Connections to Weavio are encrypted. Each account can read only its own data, enforced in the
              database itself, and extension tokens are stored only as hashes. No system is perfectly
              secure, but if something goes wrong that affects your information, Weavio will tell you.
            </p>
          </Section>

          <Section id="children" title="Children">
            <p>Weavio is for people looking for work and isn&rsquo;t meant for anyone under 16.</p>
          </Section>

          <Section id="changes" title="Changes to this policy">
            <p>
              If this policy changes, the date at the top changes with it. If a change affects what Weavio
              collects or who it shares it with, Weavio will tell you in the app before it takes effect.
            </p>
          </Section>

          <Section id="contact" title="Contact">
            <p>
              {contact ? (
                <>
                  Questions or requests: <a href={`mailto:${contact}`} className="font-semibold text-accent-dark hover:underline">{contact}</a>.
                </>
              ) : (
                <>A contact address for privacy requests is being set up and will be listed here.</>
              )}
            </p>
          </Section>
        </div>
      </div>
    </div>
  );
}

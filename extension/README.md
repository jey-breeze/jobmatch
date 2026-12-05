# Weavio browser extension

Saves jobs to Weavio from job sites. The plan is in
[`docs/EXTENSION-BUILD-PLAN.md`](../docs/EXTENSION-BUILD-PLAN.md). This folder
is its own package and is never built or imported by the Next.js app.

## Build

```bash
cd extension
npm install
npm run build        # talks to the deployed Weavio
npm run build:dev    # talks to http://localhost:3000 (run `npm run dev` at the repo root)
```

Set `WEAVE_API_BASE` to point a build at anything else, such as a Vercel
preview URL. The build writes a ready-to-load extension to `extension/dist/`.

## Load it in Chrome

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and choose `extension/dist`.
3. Pin **Weavio** from the puzzle-piece menu so it shows in the toolbar.

After rebuilding, click the reload arrow on the Weavio card in
`chrome://extensions`.

**The side panel.** In Chrome and Edge the toolbar icon opens Weavio in the
browser's side panel rather than a popup (`background.ts` sets that). The panel
stays open across tabs and reads the page in front of you when the tab changes
or navigates: on the job sites in `src/sites.ts` from install, and on any other
site after **Let Weavio read job pages on any site** in the panel (an optional
permission; **Stop reading other sites** in its footer takes it back). Reading
stays in the browser until you press Save. Firefox keeps the popup. Where this
README says "the popup", the panel behaves the same way unless noted.

## Load it in Edge or Firefox

**Edge** runs the Chrome build as is: `edge://extensions`, turn on
**Developer mode**, **Load unpacked**, choose `extension/dist`. It keeps the
same pinned ID, so one-click connect works.

**Firefox** has its own build:

```bash
npm run build:firefox   # -> extension/dist-firefox
```

Open `about:debugging#/runtime/this-firefox`, **Load Temporary Add-on…**, and
choose `extension/dist-firefox/manifest.json`. It stays until Firefox
restarts. A temporary add-on keeps the same id (`GECKO_ID` in `build.mjs`), so
one-click connect works with it too.

## Connect it to your account

**One click (Chrome, Edge, Brave):** click the Weavio toolbar icon, then
**Connect with Weavio**. A Weavio tab opens; if you're signed in, click
**Connect this browser**. Weavio creates a token and hands it straight to the
extension, so there is nothing to copy.

**One click (Firefox):** the same button, but Firefox doesn't let a web page
message an add-on, so the background script opens the connect page in
Firefox's sign-in window (`identity.launchWebAuthFlow`) with the add-on's own
redirect address. After **Connect this browser**, the page sends the window to
that address with the token in the fragment; Firefox hands it to the add-on,
which verifies it and keeps it (`src/connect-window.ts`). Weavio accepts only
its own add-on's address (`src/lib/ext/firefox-redirect.ts`).

**Paste a token (Firefox fallback):** "Trouble connecting? Paste a token
instead" in the popup, with a token from **Settings → Extension** (the form
shows only in Firefox). Chrome and Edge don't offer this: one click covers
them, and "token" means nothing to someone who just wants to save jobs.

Either way the panel then says **Connected** with your email. Revoking the
token in Settings disconnects that browser the next time the popup opens.

### How one-click connect stays safe

- The Weavio page only sends a token to extension IDs on the server's allowlist
  (`src/lib/ext/extension-ids.ts`), never to whatever ID a link asks for.
- The extension only accepts messages from its Weavio origin
  (`externally_connectable` plus an explicit origin check in
  `src/messages.ts`), and verifies a token against the API before storing it.
- If the hand-off fails, the page revokes the token it just created.

### Pinned extension IDs

`keys.json` holds public keys that pin the unpacked extension's ID, so the
allowlist can name it: production builds are
`cejfhagfdkomokknhgplodbhckcfgbgp`, dev builds are
`eogdgcmkkomgjglhmokcpgiibocnooke` (different, so both can be installed at
once). No private key is kept. Before a Chrome Web Store upload, drop the
`key` field from the manifest (the store assigns its own ID) and add the
store's ID to `WEAVE_EXTENSION_IDS`.

## Reading the page

Click the toolbar icon on a job posting and the popup shows what Weavio read:
title, employer, location, and an excerpt. Reading uses `activeTab` +
`scripting`, so the extension can read a page **only** after you click its icon
on that page — it never sees tabs you didn't point it at.

`src/collect.ts` runs in the page and only gathers raw material; the shared
`src/lib/ext/page-job.ts` interprets it (schema.org `JobPosting` data first,
page text as the fallback). Browser pages, the Chrome Web Store and PDFs can't be
read; the popup says so.

## Saving a job

Open a posting (Lever, Ashby, Greenhouse, Workday, USAJOBS, or any page with a
job on it), click the Weavio icon, then **Save to Weavio**. Weavio reads the page on
its side, saves the job (or finds it, if Weavio already has it), and scores it
against your profile; the popup shows the score. Choose **Saved** or **Applied**
to put it on your tracker, and **Open in Weavio** to land on it in the feed.
Reopening the popup on the same page later in the session shows it saved.

## Tailoring a résumé (Pro)

Once a job is saved, **Tailored résumé** offers PDF or Word and a light
polish or full rewrite (both remembered). **Tailor my résumé** takes about a
minute. The background worker runs it (`src/tailor-jobs.ts`), not the popup,
so closing the popup doesn't cancel it; the finished file waits in session
storage. **Attach to this application** drops the file straight into the
form's résumé field (tested on Greenhouse, Lever and Ashby), in one click, and
a card on the page says which field it went into. Where the page has no clear
résumé field yet (the posting rather than its form), the card stays instead:
attach from it once the form is open, drag it onto an upload box, or
**Download** the file. Nothing is ever submitted for you. The popup also recognises a
posting's application page (`/apply`, `/application`) as the same job. Accounts on the beta plan are told it's part
of Pro; someone with no résumé on file gets a link to upload one. To try it on
your own account: `npm run grant-plan -- you@example.com pro` at the repo root.

## Filling in an application

On an application form, **Fill in my details** fills the fields it is sure of
from your application details (Weavio, Settings → Applications): name,
preferred name, email, phone, where you live, your links, the work
authorization, sponsorship and relocation questions you answered, and, if you
asked for it, "I don't wish to answer" on gender, race, veteran and disability
questions. It only fills empty fields, leaves anything unclear for you, never
touches passwords, payment, ID numbers, pay or birth dates, fields about
someone else (a reference, your manager, your company), checkboxes, file
uploads or free-text questions, and never submits. Filled fields get a soft
green outline until you click into them, and the popup lists what it filled.

The filler (`src/autofill/`, built to `dist/autofill.js`) is injected only when
you click, like the page reader. `fields.ts` decides what a field asks and which
option answers it (unit-tested); `fill.ts` does the page work: text boxes,
native selects, radio groups, react-select dropdowns (Greenhouse), list-button
dropdowns (`aria-haspopup="listbox"`, Workday's "Select One" buttons), and place
boxes that search as you type (Lever, Ashby), where it picks the suggestion in
your region. Tested live on Greenhouse, Lever and Ashby; Workday against the
harness's `?form=workday` mock, built from Workday's own markup conventions.

**Workday** puts its application behind a per-employer sign-in, which the
extension never does for you. The path: **Apply** → **Autofill with Resume** →
sign in → **Attach to this application** puts your tailored résumé in Workday's
upload box, and Workday fills most of the form from it. Then on each step,
**Fill in my details** fills what's still empty. Opened on the posting itself,
Attach says this. Only the top frame is
reachable, so a form embedded from another site needs opening on its own page.

## Permissions and privacy

The manifest asks for `activeTab`, `scripting` and `storage`, plus host access
to the Weavio origin only, so installing it shows no warning about reading your
data on websites. What each is for, and the store justifications, are in
`docs/EXTENSION-BUILD-PLAN.md` (Step 4.2). The privacy policy is the Weavio
site's `/privacy`, linked from the popup; change it when the extension starts
reading or sending something new.

## How it talks to Weavio

- The token lives in `chrome.storage.local`, so each browser has its own token
  and its own row in Settings.
- API calls come from the popup (and later a background script), never from
  scripts injected into job pages: extension pages can reach the Weavio origin
  listed in `host_permissions` without CORS, while injected scripts cannot.
- Requests send the bearer token and omit cookies, so the extension only ever
  acts as the token's user.
- Every response carries `X-Weave-Request-Id`, and Weavio's log lines for the
  request carry the same id. A server error in the popup ends with
  "(Reference …)" so a report can be matched to its log.
- Requests are rate-limited per account, per hour: 60 saves, 12 tailors, 120
  tracker changes, 600 reads (`src/lib/ext/route.ts`). Over the limit, Weavio
  answers 429 with a message saying when to try again, which the popup shows.

## Preview the popup and panel without Chrome

```bash
npm run build:dev
node serve.mjs       # http://127.0.0.1:5178
```

Open `http://127.0.0.1:5178/harness.html?s=empty` (or `connected`, `revoked`,
`offline`). The harness fakes `chrome.storage` and the API so each popup state
can be checked in an ordinary tab. It is only copied into dev builds.

With `s=connected`, two more parameters pick the rest of the flow:
- `page=job | text | notjob | restricted`: what the active tab contains.
- `save=new | existing | noscore | reject | error | limited | expired`: what
  Save to Weavio gets back (a new job; one already on the tracker at
  Interviewing; a user with no résumé; a page Weavio refuses; a server error,
  shown with its reference; the hourly rate limit; a revoked token).
- `tailor=done | upgrade | no_resume | failed`: what a tailor ends in (the
  harness plays the background worker, with a short wait).
- `form=1`: a mock application with Resume/CV and Cover letter fields, for
  trying **Attach to this application**, plus contact, location,
  eligibility, self-identification, company, password and free-text fields
  for **Fill in my details** (the last three must stay empty, and so must the
  email that's already typed in).
- `profile=set | none`: whether the user has saved application details.
- `panel=1`: show it edge to edge, as the side panel. Then `page=blocked` is a
  site the panel may not read yet (its access card), `grant=no` turns down the
  permission request, and `anysite=1` starts with it already granted. Tab
  events can be played from the console with `__tabActivated({ windowId: 1 })`
  and `__tabUpdated(1, { url }, { active: true, windowId: 1, url })`.

## Publishing

`npm run package` builds the Chrome Web Store zip (`weave-<version>.zip`,
production, without the pinned `key`), which Microsoft Edge Add-ons takes
too. `npm run package:firefox` builds the Firefox zip and the source zip
Firefox Add-ons asks for. The listing text, privacy answers,
images and the steps before and after a submission, for all three stores,
are in [`store/LISTING.md`](store/LISTING.md). Regenerate the images with
`node scripts/icons.mjs` and `node scripts/screenshots.mjs` (macOS, Chrome
installed).

## Checks

```bash
npm run typecheck    # in extension/
npm test             # at the repo root; runs extension/src tests too
```

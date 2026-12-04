# Store listings

Everything the Chrome Web Store developer dashboard asks for, ready to paste,
plus the steps around a submission. Microsoft Edge Add-ons and Firefox Add-ons
reuse the same text, answers and images; what differs for each is at the end
([Edge](#microsoft-edge-add-ons), [Firefox](#firefox-add-ons)). The images in this folder are rendered by
`node scripts/screenshots.mjs` (screenshots, promo tile) and
`node scripts/icons.mjs` (icons); rerun them when the popup changes.

## Before the first submission

1. **The domain: done.** Builds point at `https://weavio.app` (its API
   calls, its one host permission, and the only site allowed to connect to
   it). Changing it later means a new version, and Chrome only installs that
   once the new address works and the old one keeps working until everyone
   has updated. It lives in `PROD_BASE` in `extension/build.mjs`.
2. **Set `PRIVACY_CONTACT_EMAIL` in Vercel** and redeploy, so `/privacy` lists a
   contact. The store requires a way to reach you.
3. **Create the developer account** at
   <https://chrome.google.com/webstore/devconsole> (one-time $5 fee, paid
   by you).

## Submitting

1. `cd extension && npm run package` builds `weave-<version>.zip`: the
   production build without the pinned `key`, which the store refuses.
2. In the dashboard: **New item**, upload the zip.
3. Fill in the tabs from the sections below. Visibility: **Unlisted** for the
   first release (installable only through its link), public later.
4. Submit for review. With only `activeTab`, `scripting`, `storage` and one
   host, review usually takes hours to a few days.

## After it's approved

1. Copy the item's ID (32 letters) and its URL.
2. In Vercel, set `WEAVE_EXTENSION_IDS` to that ID (comma-separate if there are
   several), so one-click connect accepts the store build
   (`src/lib/ext/extension-ids.ts`), and `CHROME_WEB_STORE_URL` to the listing
   URL, so the Browser Extension page (`/extension`) and Settings → Extension
   show **Add to Chrome** instead of "Coming soon". Redeploy.
3. Optional: in the dashboard's Package tab, **View public key**, and put it in
   `extension/keys.json` as `prod.key` (and the ID as `prod.id`, and in
   `PINNED_EXTENSION_IDS.prod`), so an unpacked production build shares the
   store's ID.
4. Every later upload needs a higher `version` in `extension/package.json`.

## Store listing tab

**Name:** Weavio

**Summary** (the manifest description, 116 of 132 characters):

> Save jobs from any career site to Weavio, tailor your résumé to each one, and fill in applications with your details.

**Description:**

> Weavio brings your whole job search into one place, and this extension brings Weavio to every career site.
>
> SAVE ANY JOB
> Click Weavio and it opens beside the page in your browser's side panel, and stays open as you move between postings. On Greenhouse, Lever, Ashby, Workday, LinkedIn, Indeed and other job sites it shows the job you're looking at; on an employer's own careers page, allow it once. Save adds the job to your Weavio feed with a match score against your résumé, and can put it on your application tracker as Saved or Applied. If a page is misread, fix the title, company and location before you save, or add any job by hand.
>
> A RÉSUMÉ FOR THIS JOB (Weavio Pro)
> Weavio rewrites your résumé for the role, as a PDF or a Word file, with a light polish or a full rewrite. Attach it to the application in one click, drag it onto the upload box, or download it.
>
> FILL IN THE APPLICATION
> Save your application details in Weavio once: name, contact details, where you live, your links and your work eligibility answers. On an application form, click Fill in my details and Weavio fills in the fields it's sure of, then shows you what it filled. It never fills passwords, payment details or ID numbers, and it never submits a form: you check it and click submit.
>
> PRIVATE BY DESIGN
> The panel reads the job page in front of you only while it's open, and only on job sites unless you allow more. Reading happens in your browser: nothing from a page reaches Weavio until you press Save. It can't see your browsing history. What it sends to Weavio, and why, is in our privacy policy.
>
> You'll need a Weavio account (free while in beta). Connect the extension from Weavio's settings in one click.

**Category:** Productivity › Workflow & Planning

**Language:** English (United States)

**Graphic assets** (this folder):

| Asset | File |
|---|---|
| Store icon, 128×128 | `../static/icons/icon-128.png` |
| Screenshots, 1280×800 | `screenshot-1-save.png`, `screenshot-2-tailor.png`, `screenshot-3-fill.png` |
| Small promo tile, 440×280 | `promo-tile-440x280.png` |

**Official URL / homepage:** the Weavio site. **Support URL:** the Weavio site's
`/privacy` (it carries the contact address).

## Privacy practices tab

**Single purpose:**

> Save jobs from any career site to your Weavio job search, and help you apply to them with your tailored résumé and your saved details.

**Permission justifications:**

| Permission | Justification |
|---|---|
| `sidePanel` | Weavio's interface is the browser side panel, which the user opens from the toolbar icon. It stays open beside the job posting while they save it, tailor a résumé and fill in the application, which can span several pages and tabs. |
| `activeTab` | Reads the job posting on the tab where the user clicked the extension's icon, so the panel works on that page even when the site isn't one of the listed job sites. |
| `scripting` | Runs the extension's own bundled scripts (page reader, résumé card, form filler) in the job page shown beside the panel. The reader only collects the page's title, job data and visible text, in the browser. On job sites whose pages load the posting from the site's own public data (ADP Workforce Now, Workday), it asks that same site for the posting, from the page and without the user's cookies, so the panel shows the job as Weavio will save it. On an employer's careers page that embeds a job board from a listed job site (such as Greenhouse), it reads the posting from that board's frame. Nothing goes to Weavio until Save. |
| `storage` | Keeps the user's connection token, and until the browser closes, their tailored résumé file and the jobs they saved this session. |
| Host permission (the Weavio site) | Sends the job the user saves to their Weavio account, and gets their tailored résumé and application details from it. |
| Host permissions (job sites: Greenhouse, Lever, Ashby, Workday career sites, SmartRecruiters, iCIMS, LinkedIn, Indeed and the others in the manifest) | While the side panel is open, it reads the job posting in front of the user on these job sites so it can show the job without another click as they move between postings. Recruiting hosts only: never an HR suite's employee or payroll pages. Nothing is sent to Weavio until the user presses Save. |
| Optional host permission (`https://*/*`) | Requested from the panel only when the user asks Weavio to work on a site that isn't a listed job site, such as an employer's own careers page. Same use as above; the user can turn it off from the panel. |

**Are you using remote code?** No. Every script the extension runs is in the
package.

**Data usage** (what the extension handles; tick these):

- **Personally identifiable information**: yes. The user's saved application
  details (name, email, phone, address fields) are fetched from Weavio and typed
  into a form when they click Fill in my details.
- **Authentication information**: yes. The connection token that identifies
  the user to Weavio.
- **Location**: yes. The city, region and postal code in their application
  details.
- **Website content**: yes. The text and job data of a page the user chooses
  to save. The panel reads the page in front of the user in the browser to
  show the job; only a page they save is sent to Weavio.
- Not collected: health, financial and payment, personal communications, web
  history, user activity.

**Certifications** (all true; tick all three): the data isn't sold to third
parties; isn't used or transferred for purposes unrelated to the single
purpose; isn't used to determine creditworthiness or for lending.

**Privacy policy URL:** `https://weavio.app/privacy`

## Distribution tab

Visibility **Unlisted** for testers, then **Public**. Regions: all.

## Microsoft Edge Add-ons

Edge also installs from the Chrome Web Store, so this listing is optional
reach: Edge users see it in their own store, and Settings → Extension offers
**Add to Edge** once it exists.

1. **Account:** register in Partner Center
   (<https://partner.microsoft.com/dashboard/microsoftedge/public/login?ref=dd>).
   Free.
2. **Package:** the same `weave-<version>.zip` from `npm run package`.
   **Create new extension**, upload it.
3. **Availability:** Visibility **Hidden** for testers (installable from its
   link), **Public** later. Markets: all.
4. **Properties:** Category **Productivity**. Website and support: the Weavio
   domain.
5. **Privacy:** the single purpose, permission justifications, remote code
   (**No**) and data usage from [Privacy practices tab](#privacy-practices-tab)
   above, and the privacy policy URL.
6. **Store listing (English):** the description from
   [Store listing tab](#store-listing-tab) (Edge needs at least 250
   characters), the logo `edge-logo-300.png`, the small promotional tile
   `promo-tile-440x280.png`, and the three 1280x800 screenshots.
7. **Notes for certification:** "Weavio is a job-search web app; the
   extension needs a Weavio account. Test account: <email / password for a
   test account>. Connect via the popup's Connect with Weavio, open any job
   posting (for example a boards.greenhouse.io job), and click Save to
   Weavio." Certification can take up to seven business days.
8. **After approval:** add the Edge item's ID to `WEAVE_EXTENSION_IDS` in
   Vercel (comma-separated with the Chrome one), so one-click connect accepts
   the Edge build, and set `EDGE_ADDONS_URL` to the listing URL. Redeploy.

## Firefox Add-ons

Firefox gets its own build (`npm run package:firefox`): a Firefox manifest,
Firefox's `browser.*` API, and one-click connect through Firefox's sign-in
window, since Firefox doesn't let a web page message an extension. That needs
the `identity` permission; if a reviewer asks: "Connects the add-on to the
user's Weavio account: opens Weavio's connect page in the sign-in window and
receives the account token at the add-on's own redirect address. Used only
when the user clicks Connect with Weavio." Pasting a token stays as a
fallback.

1. **Account:** sign in to the Developer Hub
   (<https://addons.mozilla.org/developers/>) with a Mozilla account. Free.
2. **Package:** `cd extension && npm run package:firefox` builds
   `weave-firefox-<version>.zip` and `weave-firefox-<version>-source.zip`
   (the committed source it's built from). Commit first: the source zip is
   taken from the last commit.
3. **Submit a New Add-on:** for testers choose **On your own** (Mozilla
   signs it and gives you an `.xpi` to share); for everyone, **On this site**.
   Upload the Firefox zip. Compatibility: **Firefox** only; leave Android
   unticked (the extension is for desktop).
4. **Source code:** answer **Yes** (the code is bundled) and upload the
   source zip. Build notes for the reviewer: "Node 24 and npm. At the
   repository root: `npm ci`. Then `cd extension && npm ci && npm run
   build:firefox`. The output in `extension/dist-firefox` matches the
   submitted package."
5. **Listing:** name **Weavio**; summary (up to 250 characters) from the
   short description above; the description; category **Search Tools** or
   **Other**; support email and site; privacy policy URL; the three
   screenshots.
6. **Data collection:** the manifest already declares it
   (`data_collection_permissions`: website content, authentication info,
   personally identifying info, location), matching the privacy answers
   above. Firefox shows this at install.
7. **After approval:** set `FIREFOX_ADDONS_URL` in Vercel to the listing URL,
   so Settings → Extension shows **Add to Firefox** to Firefox users.
   Redeploy.

The add-on's id, `weave-extension@jey-breeze` (`GECKO_ID` in `build.mjs`), is
permanent once it's listed: never change it.

# Chrome Web Store listing

Everything the Chrome Web Store developer dashboard asks for, ready to paste,
plus the steps around a submission. The images in this folder are rendered by
`node scripts/screenshots.mjs` (screenshots, promo tile) and
`node scripts/icons.mjs` (icons); rerun them when the popup changes.

## Before the first submission

1. **Decide the domain.** The Weave address is built into the extension (its
   API calls and its one host permission). The first package points at
   `https://jobmatch-phi-azure.vercel.app`. Moving to a custom domain later
   means a new version, which Chrome installs for users automatically but
   which needs the old address to keep working until everyone has updated.
   To ship on the final domain instead, change `PROD_BASE` in
   `extension/build.mjs` first.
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
   URL, so Settings → Extension shows **Add to Chrome**. Redeploy.
3. Optional: in the dashboard's Package tab, **View public key**, and put it in
   `extension/keys.json` as `prod.key` (and the ID as `prod.id`, and in
   `PINNED_EXTENSION_IDS.prod`), so an unpacked production build shares the
   store's ID.
4. Every later upload needs a higher `version` in `extension/package.json`.

## Store listing tab

**Name:** Weave

**Summary** (the manifest description, 116 of 132 characters):

> Save jobs from any career site to Weave, tailor your résumé to each one, and fill in applications with your details.

**Description:**

> Weave brings your whole job search into one place, and this extension brings Weave to every career site.
>
> SAVE ANY JOB
> On a job posting, from Greenhouse, Lever, Ashby, Workday or an employer's own careers page, click Weave. It reads the job, adds it to your Weave feed with a match score against your résumé, and can put it on your application tracker as Saved or Applied.
>
> A RÉSUMÉ FOR THIS JOB (Weave Pro)
> Weave rewrites your résumé for the role, as a PDF or a Word file, with a light polish or a full rewrite. Attach it to the application in one click, drag it onto the upload box, or download it.
>
> FILL IN THE APPLICATION
> Save your application details in Weave once: name, contact details, where you live, your links and your work eligibility answers. On an application form, click Fill in my details and Weave fills in the fields it's sure of, then shows you what it filled. It never fills passwords, payment details or ID numbers, and it never submits a form: you check it and click submit.
>
> PRIVATE BY DESIGN
> The extension does nothing on a page until you click its icon there. It can't see your browsing history or other tabs. What it sends to Weave, and why, is in our privacy policy.
>
> You'll need a Weave account (free while in beta). Connect the extension from Weave's settings in one click.

**Category:** Productivity › Workflow & Planning

**Language:** English (United States)

**Graphic assets** (this folder):

| Asset | File |
|---|---|
| Store icon, 128×128 | `../static/icons/icon-128.png` |
| Screenshots, 1280×800 | `screenshot-1-save.png`, `screenshot-2-tailor.png`, `screenshot-3-fill.png` |
| Small promo tile, 440×280 | `promo-tile-440x280.png` |

**Official URL / homepage:** the Weave site. **Support URL:** the Weave site's
`/privacy` (it carries the contact address).

## Privacy practices tab

**Single purpose:**

> Save jobs from any career site to your Weave job search, and help you apply to them with your tailored résumé and your saved details.

**Permission justifications:**

| Permission | Justification |
|---|---|
| `activeTab` | Reads the job posting on the tab where the user clicked the extension's icon, and puts their tailored résumé or saved application details on that page, only after that click. |
| `scripting` | Runs the extension's own bundled scripts (page reader, résumé card, form filler) in the tab the user clicked the icon on. |
| `storage` | Keeps the user's connection token, and until the browser closes, their tailored résumé file and the jobs they saved this session. |
| Host permission (the Weave site) | Sends the job the user saves to their Weave account, and gets their tailored résumé and application details from it. |

**Are you using remote code?** No. Every script the extension runs is in the
package.

**Data usage** (what the extension handles; tick these):

- **Personally identifiable information**: yes. The user's saved application
  details (name, email, phone, address fields) are fetched from Weave and typed
  into a form when they click Fill in my details.
- **Authentication information**: yes. The connection token that identifies
  the user to Weave.
- **Location**: yes. The city, region and postal code in their application
  details.
- **Website content**: yes. The text and job data of a page the user chooses
  to save.
- Not collected: health, financial and payment, personal communications, web
  history, user activity.

**Certifications** (all true; tick all three): the data isn't sold to third
parties; isn't used or transferred for purposes unrelated to the single
purpose; isn't used to determine creditworthiness or for lending.

**Privacy policy URL:** `https://<the Weave domain>/privacy`

## Distribution tab

Visibility **Unlisted** for testers, then **Public**. Regions: all.

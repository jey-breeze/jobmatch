import { interpretPage, type PageJob, type RawPage } from '../../src/lib/ext/page-job';
import {
  feedPath,
  scoreBandOf,
  statusForChoice,
  type ApplicationProfileData,
  type CaptureEdits,
  type CaptureSaved,
  type TrackChoice,
  type TrackerStage,
} from '../../src/lib/ext/protocol';
import { fetchMe, fetchProfile, saveJob, trackJob, withReference, type ApiError, type MeResult } from './api';
import type { FillReport } from './autofill/fill';
import { collectPage } from './collect';
import { previewFromAts, readEmbeddedFrame } from './ats-preview';
import {
  corrected,
  editsFrom,
  emptyManual,
  fieldsOf,
  manualJob,
  type JobFields,
  type ManualFields,
} from '../../src/lib/ext/job-edits';
import { claimedUrl } from '../../src/lib/ingestion/capture-resolvers';
import { showDropChip } from './dropchip';
import { API_BASE, CONNECT_IN_WINDOW, IN_SIDE_PANEL, PRIVACY_URL, SETTINGS_URL, connectUrl } from './config';
import { MSG_CONNECT_WINDOW, type ConnectResponse } from '../../src/lib/ext/protocol';
import { ANY_SITE, isScriptable } from './sites';
import { recallSaved, rememberSaved } from './saved';
import { clearToken, getToken, setToken, TOKEN_KEY } from './storage';
import {
  DEFAULT_PREFS,
  fromBase64,
  isActive,
  MSG_TAILOR_START,
  PREFS_KEY,
  readPrefs,
  tailorKey,
  type TailorJob,
  type TailorPrefs,
} from './tailor-jobs';

/**
 * The side panel (Chrome, Edge) or toolbar popup (Firefox): connect this browser to a Weavio account, read the job on
 * the current page, save it to Weavio (scored against the user's profile), put
 * it on the tracker as Saved or Applied, tailor a résumé to it as a PDF or Word
 * file (Pro; the background worker runs it, tailor-jobs.ts), fill the
 * application form from the user's application profile (autofill/), and link
 * back to it in Weavio. The main
 * connect path is one-click (open the Weavio connect page, which hands the
 * extension a token); pasting a token is the fallback. Rendered with plain DOM
 * calls and textContent (never innerHTML), so nothing from the API or the page
 * is parsed as HTML.
 *
 * The side panel stays open while the user moves between tabs, so it reads the
 * page again whenever the tab in front of them changes or navigates (see "The
 * side panel follows the page" below). It can read pages on the job sites in
 * sites.ts, and on any other site once the user grants that from the panel.
 * Reading stays in the browser; nothing is sent until Save, Tailor or Fill.
 */

type Notice = { tone: 'error' | 'info'; text: string };

/**
 * What the panel read off the active tab. `raw` is what gets sent to Weavio,
 * and only on Save. `no_access`: a site the extension hasn't been allowed to
 * read (not one of the job sites, and the user hasn't allowed any site).
 */
type PageRead =
  | { kind: 'reading' }
  | { kind: 'unreadable' }
  | { kind: 'no_access' }
  | { kind: 'read'; job: PageJob; raw: RawPage };

/** Saving the page's job to Weavio, then choosing its tracker stage. */
type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; saved: CaptureSaved; tracking: TrackChoice | null; notice?: Notice }
  | { kind: 'failed'; notice: Notice };

/** Filling the application form on this page from the application profile. */
type FillState =
  | { kind: 'idle' }
  | { kind: 'filling' }
  | { kind: 'filled'; report: FillReport }
  /** The user hasn't saved an application profile in Weavio yet. */
  | { kind: 'no_profile' }
  | { kind: 'failed'; notice: Notice };

type View =
  | { kind: 'checking' }
  | { kind: 'disconnected'; notice?: Notice; draft?: string; paste?: boolean }
  | { kind: 'connecting'; draft: string }
  | { kind: 'connected'; email: string | null; name: string | null; page: PageRead; save: SaveState; fill: FillState }
  | { kind: 'unreachable'; notice: Notice };

const app = document.getElementById('app') as HTMLElement;
let current: View = { kind: 'checking' };

type Child = Node | string | null | undefined | false;

function h(tag: string, props: Record<string, string> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') el.className = value;
    else el.setAttribute(key, value);
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    el.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return el;
}

function button(label: string, onClick: () => void, variant: 'primary' | 'secondary' | 'link' | 'choice' = 'primary', disabled = false) {
  const el = h('button', { type: 'button', class: `btn btn-${variant}` }, label) as HTMLButtonElement;
  el.disabled = disabled;
  el.addEventListener('click', onClick);
  return el;
}

function notice(n: Notice | undefined) {
  return n ? h('p', { class: `notice notice-${n.tone}`, role: n.tone === 'error' ? 'alert' : 'status' }, n.text) : null;
}

function openSettings() {
  void chrome.tabs.create({ url: SETTINGS_URL });
}

/** The popup closes itself after sending the user somewhere; the panel stays. */
function closePopup() {
  if (!IN_SIDE_PANEL) window.close();
}

/** Open a Weavio page in a new tab, next to the posting. */
function openWeave(path: string) {
  void chrome.tabs.create({ url: `${API_BASE}${path}` });
  closePopup();
}

/** Open the Weavio connect page; it finishes the connection in that tab. */
function openConnect() {
  if (CONNECT_IN_WINDOW) {
    // Firefox: the background script opens the sign-in window (this popup
    // closes as it opens). Success shows up through the stored token; a
    // failure is reported here if the popup is still open.
    render({ kind: 'disconnected', notice: { tone: 'info', text: 'Finish connecting in the Weavio window.' } });
    void (chrome.runtime.sendMessage({ type: MSG_CONNECT_WINDOW }) as Promise<ConnectResponse | undefined>).then(
      (result) => {
        if (result && !result.ok) {
          render({
            kind: 'disconnected',
            notice: { tone: 'error', text: 'Weavio didn’t finish connecting. Try again, or paste a token instead.' },
          });
        }
      },
      (error: unknown) => {
        render({
          kind: 'disconnected',
          notice: { tone: 'error', text: `Couldn’t open the Weavio window: ${error instanceof Error ? error.message : String(error)}` },
        });
      },
    );
    return;
  }
  void chrome.tabs.create({ url: connectUrl(chrome.runtime.id) });
  closePopup();
}

/** What to tell the user for each failed connect, in their terms. */
function failureNotice(result: Exclude<MeResult, { kind: 'ok' }>): Notice {
  switch (result.kind) {
    case 'malformed':
      return { tone: 'error', text: 'That doesn’t look like a Weavio token. Tokens start with wv_ext_.' };
    case 'auth':
      return {
        tone: 'error',
        text: 'That token didn’t work. It may have been revoked. Create a new one in Weavio settings.',
      };
    case 'network':
      return { tone: 'error', text: 'Couldn’t reach Weavio. Check your connection and try again.' };
    case 'server':
      return { tone: 'error', text: withReference(result.message ?? 'Weavio had a problem. Try again in a minute.', result.ref) };
  }
}

/** One strand of the mark, centered and lying along +x. */
const STRAND =
  'M-382 0L-377-14L-363-27L-340-39L-309-47L-270-54L-225-57L-173-59L173-59L225-57L270-54L309-47L340-39L363-27L377-14L382 0L377 14L363 27L340 39L309 47L270 54L225 57L173 59L-173 59L-225 57L-270 54L-309 47L-340 39L-363 27L-377 14Z';

/** The Weavio mark, as on the site (src/components/WeaveMark.tsx). */
function mark(): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag: string, attrs: Record<string, string>) => {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    return node;
  };
  const svg = el('svg', { viewBox: '214 214 770 770', class: 'mark', 'aria-hidden': 'true' }) as SVGSVGElement;
  // The popup draws one mark, so a fixed gradient id can't collide.
  const grad = el('linearGradient', { id: 'mark-grad', gradientUnits: 'userSpaceOnUse', x1: '-382', y1: '0', x2: '382', y2: '0' });
  grad.append(el('stop', { offset: '0', 'stop-color': '#ff3131' }), el('stop', { offset: '1', 'stop-color': '#ff914d' }));
  const defs = el('defs', {});
  defs.append(grad);
  svg.append(defs);
  const strands: [string, string, string?][] = [
    ['translate(502.9 513.2) rotate(133.54)', '#ff3131'],
    ['translate(659.3 685.4) rotate(133.53)', '#ff5757'],
    ['translate(693.4 510.6) rotate(45.69)', 'url(#mark-grad)', '0.83'],
    ['translate(505.6 655.2) rotate(45.74)', 'url(#mark-grad)', '0.83'],
  ];
  for (const [transform, fill, opacity] of strands) {
    svg.append(el('path', { d: STRAND, transform, fill, ...(opacity ? { 'fill-opacity': opacity } : {}) }));
  }
  return svg;
}

function header() {
  const host = new URL(API_BASE).host;
  return h(
    'header',
    { class: 'header', 'aria-label': 'Weavio' },
    mark(),
    h('span', { class: 'wordmark', 'aria-hidden': 'true' }, 'WEA', h('span', { class: 'v' }, 'V'), 'IO'),
    API_BASE.startsWith('http://localhost') ? h('span', { class: 'env' }, host) : null,
  );
}

function render(view: View) {
  current = view;
  app.replaceChildren(header(), body(view));
}

/** Whether the user has let the extension read pages on any site (side panel only). */
let anySite = false;

async function checkAnySite(): Promise<boolean> {
  if (!IN_SIDE_PANEL) return false;
  try {
    anySite = await chrome.permissions.contains({ origins: [...ANY_SITE] });
  } catch {
    anySite = false;
  }
  return anySite;
}

/**
 * Read the job on the active tab. The popup may because the user clicked the
 * icon (activeTab). The panel may on the job sites in sites.ts, on any site
 * once the user allowed it, and on the tab whose icon they clicked.
 */
async function readActivePage(): Promise<PageRead> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) return { kind: 'unreadable' };
    // Without the "tabs" permission, Chrome only tells the extension a tab's
    // address when it may read that tab. No address: not allowed here, unless
    // it already may read every site, in which case it's a browser page.
    if (IN_SIDE_PANEL && tab.url === undefined) {
      return (await checkAnySite()) ? { kind: 'unreadable' } : { kind: 'no_access' };
    }
    if (tab.url !== undefined && !isScriptable(tab.url)) return { kind: 'unreadable' };
    const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: collectPage });
    const collected = result?.result as RawPage | undefined;
    if (!collected) return { kind: 'unreadable' };
    // A job board embedded in the page (Greenhouse on an employer's careers
    // site) holds the posting in its frame. Only that frame's address is kept,
    // so Save reads the posting from the board; no other frame leaves the browser.
    const atsUrl = claimedUrl(collected.url, collected.frames);
    const frameUrl = atsUrl && atsUrl !== collected.url ? atsUrl : null;
    const raw: RawPage = { ...collected, frames: frameUrl ? [frameUrl] : [] };
    const read = interpretPage(raw);
    if (frameUrl) {
      const framed = await readEmbeddedFrame(tab.id, frameUrl);
      if (framed) {
        const job = interpretPage(framed);
        return { kind: 'read', job: { ...job, url: raw.url, company: job.company ?? read.company }, raw };
      }
      return { kind: 'read', job: read, raw };
    }
    // Sites that draw the posting from their own data are previewed from it,
    // as Save reads them. The company falls back to the page's reading,
    // because the data doesn't always name one (the server asks then).
    const ats = await previewFromAts(tab.id, raw.url);
    return { kind: 'read', job: ats ? { ...ats, company: ats.company ?? read.company } : read, raw };
  } catch {
    // chrome:// pages, the Chrome Web Store, PDFs and the like refuse scripts.
    return { kind: 'unreadable' };
  }
}

/** Show the connected view, then fill in the page once it's read. */
async function showConnected(email: string | null, name: string | null) {
  render({ kind: 'connected', email, name, page: { kind: 'reading' }, save: { kind: 'idle' }, fill: { kind: 'idle' } });
  await refreshPage();
}

/** Counts reads, so a slow one that a newer one overtook is dropped. */
let readSeq = 0;

/**
 * Read the page in front of the user again and reset what the panel shows for
 * it: the save, the fill, and the tailor all belong to the page.
 */
async function refreshPage() {
  if (current.kind !== 'connected') return;
  const seq = ++readSeq;
  placeNotice = null;
  tailorFor = null;
  corrections = null;
  // A job being added by hand survives: the person may switch tabs to copy
  // its description. Corrections belong to the page they were made on.
  if (draft?.mode === 'edit') draft = null;
  render({ ...current, page: { kind: 'reading' }, save: { kind: 'idle' }, fill: { kind: 'idle' } });
  await checkAnySite();
  const page = await readActivePage();
  // Saved from this page earlier this session: show that, not a Save button.
  const earlier = page.kind === 'read' ? await recallSaved(page.raw.url) : null;
  // Only update if nothing else (a newer read, Disconnect) changed the view meanwhile.
  if (seq !== readSeq || current.kind !== 'connected') return;
  const save: SaveState = earlier ? { kind: 'saved', saved: earlier, tracking: null } : { kind: 'idle' };
  render({ ...current, page, save });
  if (earlier) await watchTailor(earlier.jobId);
}

/** Update the save state, if the connected view is still showing. */
function setSave(save: SaveState) {
  if (current.kind === 'connected') render({ ...current, save });
}

/** A failed save or track, in the user's terms. A dead token disconnects. */
async function apiFailure(error: ApiError): Promise<Notice | null> {
  switch (error.kind) {
    case 'auth':
      await clearToken();
      render({
        kind: 'disconnected',
        notice: {
          tone: 'error',
          text: 'This browser was disconnected from your Weavio account. Connect again to keep saving jobs.',
        },
      });
      return null;
    case 'network':
      return { tone: 'error', text: 'Couldn’t reach Weavio. Check your connection and try again.' };
    case 'rejected':
      return { tone: 'error', text: error.message };
    case 'server':
      return { tone: 'error', text: withReference(error.message ?? 'Weavio had a problem. Try again in a minute.', error.ref) };
  }
}

async function saveCurrent() {
  if (current.kind !== 'connected' || current.page.kind !== 'read') return;
  const { raw } = current.page;
  const token = await getToken();
  if (!token) {
    render({ kind: 'disconnected' });
    return;
  }
  setSave({ kind: 'saving' });
  const result = await saveJob(API_BASE, token, raw, undefined, corrections);
  if (result.kind === 'ok') {
    await rememberSaved(raw.url, result.saved);
    setSave({ kind: 'saved', saved: result.saved, tracking: null });
    await watchTailor(result.saved.jobId);
    return;
  }
  const n = await apiFailure(result);
  if (n) setSave({ kind: 'failed', notice: n });
}

async function track(choice: TrackChoice) {
  if (current.kind !== 'connected' || current.save.kind !== 'saved' || current.page.kind !== 'read') return;
  const { saved } = current.save;
  const { url } = current.page.raw;
  const token = await getToken();
  if (!token) {
    render({ kind: 'disconnected' });
    return;
  }
  setSave({ kind: 'saved', saved, tracking: choice });
  const result = await trackJob(API_BASE, token, saved.jobId, choice);
  if (result.kind === 'ok') {
    // Applied is sticky in the feed; Saved never overrides it.
    const status = saved.status === 'applied' ? 'applied' : statusForChoice(choice);
    const next: CaptureSaved = { ...saved, trackerStage: result.tracked.stage, status };
    await rememberSaved(url, next);
    setSave({ kind: 'saved', saved: next, tracking: null });
    return;
  }
  const n = await apiFailure(result);
  if (n) setSave({ kind: 'saved', saved, tracking: null, notice: n });
}

function excerpt(text: string, max = 220): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max).trimEnd()}…` : flat;
}

function pageCard(page: PageRead): HTMLElement {
  if (page.kind === 'reading') {
    return h('div', { class: 'card' }, h('p', { class: 'muted small' }, 'Reading this page…'));
  }
  if (page.kind === 'unreadable') {
    return h(
      'div',
      { class: 'card' },
      h(
        'p',
        { class: 'muted small' },
        IN_SIDE_PANEL
          ? 'Weavio can’t read this page. Open a job posting and it shows up here.'
          : 'Weavio can’t read this page. Open a job posting and click the icon again.',
      ),
    );
  }
  if (page.kind === 'no_access') return accessCard();

  const job = corrected(page.job, corrections);
  const edit = button(job.looksLikeJob ? 'Edit' : 'It’s a job: fix the details', () => startEdit(page.job), 'link');
  edit.classList.add('btn-inline');
  if (!job.looksLikeJob) {
    return h(
      'div',
      { class: 'card' },
      h('p', { class: 'card-title' }, job.title ?? 'This page'),
      h('p', { class: 'muted small' }, 'This doesn’t look like a job posting.'),
      edit,
    );
  }

  const meta = [job.company, job.location].filter(Boolean).join(' · ');
  return h(
    'div',
    { class: 'card' },
    h('div', { class: 'card-head' }, h('p', { class: 'card-title' }, job.title ?? 'Untitled job'), edit),
    meta ? h('p', { class: 'muted small' }, meta) : null,
    job.description ? h('p', { class: 'excerpt' }, excerpt(job.description)) : null,
    h(
      'p',
      { class: 'tag' },
      corrections
        ? 'Edited by you'
        : job.source === 'structured'
          ? 'Read from the posting’s job data'
          : 'Read from the page text',
    ),
  );
}

/**
 * The person's corrections to what the panel read (title, employer,
 * location), sent with Save. Cleared when the panel reads another page.
 */
let corrections: CaptureEdits | null = null;

/** A form being filled in: correcting the reading, or adding a job by hand. */
type Draft =
  | { mode: 'edit'; read: PageJob; fields: JobFields }
  | { mode: 'manual'; fields: ManualFields; busy: boolean; error: string | null };
let draft: Draft | null = null;

function startEdit(read: PageJob) {
  draft = { mode: 'edit', read, fields: fieldsOf(corrected(read, corrections)) };
  if (current.kind === 'connected') render(current);
}

function finishEdit() {
  if (draft?.mode !== 'edit') return;
  corrections = editsFrom(draft.read, draft.fields);
  draft = null;
  if (current.kind === 'connected') render(current);
}

function cancelDraft() {
  draft = null;
  if (current.kind === 'connected') render(current);
}

/** A labeled text field bound to one key of a draft's fields; typing doesn't re-render. */
function field<T extends object>(
  fields: T,
  key: keyof T & string,
  label: string,
  opts: { multiline?: boolean; placeholder?: string; required?: boolean; type?: string } = {},
): HTMLElement {
  const id = `field-${key}`;
  const input = h(opts.multiline ? 'textarea' : 'input', {
    id,
    ...(opts.multiline ? { rows: '5' } : { type: opts.type ?? 'text' }),
    ...(opts.placeholder ? { placeholder: opts.placeholder } : {}),
    ...(opts.required ? { required: '' } : {}),
    autocomplete: 'off',
  }) as HTMLInputElement | HTMLTextAreaElement;
  input.value = String(fields[key] ?? '');
  input.addEventListener('input', () => {
    (fields as Record<string, unknown>)[key] = input.value;
  });
  return h('div', { class: 'field' }, h('label', { class: 'label', for: id }, label), input);
}

function editForm(d: Extract<Draft, { mode: 'edit' }>): HTMLElement {
  const form = h(
    'form',
    { class: 'form', 'aria-label': 'Fix the job’s details' },
    field(d.fields, 'title', 'Job title', { required: true }),
    field(d.fields, 'company', 'Company', { required: true }),
    field(d.fields, 'location', 'Location', { placeholder: 'City, region, or Remote' }),
    field(d.fields, 'salary', 'Salary (optional)', { placeholder: '$120,000 – $150,000, or $40/hr' }),
    field(d.fields, 'description', 'Description', {
      multiline: true,
      placeholder: 'Paste the job description for a better match score.',
    }),
    h('p', { class: 'muted small' }, 'Weavio saves the job with these details.'),
    h('div', { class: 'row' }, button('Done', finishEdit, 'secondary'), button('Cancel', cancelDraft, 'link')),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    finishEdit();
  });
  return form;
}

function startManual(page: PageRead) {
  draft = { mode: 'manual', fields: emptyManual(page.kind === 'read' ? page.raw.url : null), busy: false, error: null };
  if (current.kind === 'connected') render(current);
}

function manualForm(d: Extract<Draft, { mode: 'manual' }>): HTMLElement {
  const form = h(
    'form',
    { class: 'form', 'aria-label': 'Add a job by hand' },
    h('p', { class: 'muted small' }, 'For a job Weavio can’t read, or one you heard about somewhere else.'),
    field(d.fields, 'title', 'Job title', { required: true }),
    field(d.fields, 'company', 'Company', { required: true }),
    field(d.fields, 'location', 'Location', { placeholder: 'City, region, or Remote' }),
    field(d.fields, 'url', 'Link to the posting', { type: 'url', placeholder: 'https://', required: true }),
    field(d.fields, 'salary', 'Salary (optional)', { placeholder: '$120,000 – $150,000, or $40/hr' }),
    field(d.fields, 'description', 'Description (optional)', {
      multiline: true,
      placeholder: 'Paste the job description for a better match score.',
    }),
    d.error ? notice({ tone: 'error', text: d.error }) : null,
    h(
      'div',
      { class: 'row row-fill' },
      button(d.busy ? 'Saving…' : 'Save to Weavio', () => void saveManual(), 'primary', d.busy),
      button('Cancel', cancelDraft, 'link'),
    ),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void saveManual();
  });
  return form;
}

async function saveManual() {
  if (current.kind !== 'connected' || draft?.mode !== 'manual' || draft.busy) return;
  const d = draft;
  const check = manualJob(d.fields);
  if (!check.ok) {
    d.error = check.message;
    render(current);
    return;
  }
  const token = await getToken();
  if (!token) {
    render({ kind: 'disconnected' });
    return;
  }
  d.busy = true;
  d.error = null;
  render(current);
  const result = await saveJob(API_BASE, token, check.raw, undefined, check.edits);
  if (draft !== d || current.kind !== 'connected') return;
  if (result.kind === 'ok') {
    draft = null;
    await rememberSaved(check.raw.url, result.saved);
    if (current.kind !== 'connected') return;
    // The added job takes the page's place, with its tracker choice and tailoring.
    render({
      ...current,
      page: { kind: 'read', job: check.job, raw: check.raw },
      save: { kind: 'saved', saved: result.saved, tracking: null },
    });
    await watchTailor(result.saved.jobId);
    return;
  }
  d.busy = false;
  const n = await apiFailure(result);
  if (!n) return;
  d.error = n.text;
  if (current.kind === 'connected') render(current);
}

const STAGE_LABEL: Record<TrackerStage, string> = {
  saved: 'Saved',
  applied: 'Applied',
  interview: 'Interviewing',
  offer: 'Offer',
  closed: 'Closed',
};

const BAND_LABEL = { strong: 'Strong match', good: 'Good match', low: 'Low match' } as const;

function scoreLine(score: number | null): HTMLElement {
  if (score === null) {
    return h('p', { class: 'muted small' }, 'Add your résumé in Weavio to see how well this matches.');
  }
  const band = scoreBandOf(score);
  return h(
    'p',
    { class: 'score-line' },
    h('span', { class: `score score-${band}` }, `${score}%`),
    h('span', { class: 'small' }, BAND_LABEL[band]),
  );
}

/** The job as Weavio saved it: Weavio's own title and employer, and the score. */
function savedCard(state: Extract<SaveState, { kind: 'saved' }>): HTMLElement {
  const { saved } = state;
  const meta = [saved.company, saved.location].filter(Boolean).join(' · ');
  return h(
    'div',
    { class: 'card' },
    h('p', { class: 'card-title' }, saved.title),
    meta ? h('p', { class: 'muted small' }, meta) : null,
    scoreLine(saved.score),
    h('p', { class: 'tag tag-ok' }, saved.alreadyExisted ? 'Already in Weavio' : 'Saved to your feed'),
  );
}

/** Save, or once saved, the tracker choice and the way back into Weavio. */
function saveControls(page: PageRead, save: SaveState): HTMLElement | null {
  if (page.kind !== 'read') return null;

  if (save.kind === 'idle' || save.kind === 'failed' || save.kind === 'saving') {
    const busy = save.kind === 'saving';
    const likely = corrected(page.job, corrections).looksLikeJob;
    return h(
      'div',
      { class: 'stack' },
      save.kind === 'failed' ? notice(save.notice) : null,
      button(
        busy ? 'Saving…' : likely ? 'Save to Weavio' : 'Save anyway',
        () => void saveCurrent(),
        likely ? 'primary' : 'secondary',
        busy,
      ),
      busy
        ? h('p', { class: 'muted small center', role: 'status' }, 'Reading the posting and scoring it against your profile.')
        : null,
    );
  }

  const { saved, tracking } = save;
  const stage = saved.trackerStage;
  // Past Applied, the tracker is where the stage moves; the popup just says so.
  const beyond = stage === 'interview' || stage === 'offer' || stage === 'closed';
  const choice = (value: TrackChoice, label: string) => {
    const current = stage === value;
    // Applied never goes back to Saved.
    const locked = current || (value === 'saved' && stage === 'applied');
    const el = button(tracking === value ? `${label}…` : label, () => void track(value), current ? 'primary' : 'secondary', locked || tracking !== null);
    el.setAttribute('aria-pressed', String(current));
    return el;
  };

  return h(
    'div',
    { class: 'stack' },
    h('p', { class: 'section-label' }, 'Tracker'),
    beyond && stage
      ? h('p', { class: 'small' }, `On your tracker · ${STAGE_LABEL[stage]}`)
      : h('div', { class: 'segmented', role: 'group', 'aria-label': 'Tracker stage' }, choice('saved', 'Saved'), choice('applied', 'Applied')),
    notice(save.notice),
    h(
      'div',
      { class: 'row row-fill' },
      button('Open in Weavio', () => openWeave(feedPath(saved.jobId, saved.status)), 'secondary'),
      stage ? button('View tracker', () => openWeave('/tracker'), 'link') : null,
    ),
  );
}

// ---------------------------------------------------------------- reading other sites

/** Set when the user turns down the "any site" request, until the page changes. */
let accessDeclined = false;

/**
 * Ask to read job pages on any site. Must run straight from the click: Chrome
 * only shows the permission prompt during a user gesture, so nothing is
 * awaited before the request.
 */
function requestAnySite() {
  chrome.permissions
    .request({ origins: [...ANY_SITE] })
    .then((granted) => {
      // A grant fires permissions.onAdded, which reads the page again.
      if (!granted) {
        accessDeclined = true;
        rerender();
      }
    })
    .catch((error: unknown) => {
      console.warn('[weave] permission request', error);
      accessDeclined = true;
      rerender();
    });
}

/** Take back the "any site" permission; the job sites keep working. */
function revokeAnySite() {
  chrome.permissions
    .remove({ origins: [...ANY_SITE] })
    .catch((error: unknown) => console.warn('[weave] permission remove', error));
}

/** A site Weavio may not read yet: what that means, and the one-time way to allow it. */
function accessCard(): HTMLElement {
  return h(
    'div',
    { class: 'card stack' },
    h('p', { class: 'card-title' }, 'Weavio can’t read this site yet'),
    h(
      'p',
      { class: 'muted small' },
      'Weavio reads postings on the main job sites by itself. To use it on company career pages and other sites, let it read the page you’re on while this panel is open. Nothing is sent to Weavio until you press Save.',
    ),
    accessDeclined
      ? notice({ tone: 'info', text: 'No problem. Weavio still works on the main job sites, such as Greenhouse, Lever, Workday and LinkedIn.' })
      : null,
    button('Let Weavio read job pages on any site', requestAnySite),
  );
}

// ---------------------------------------------------------------- the side panel follows the page

/** The window this panel belongs to; each window has its own panel. */
let panelWindowId: number | undefined;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Read the page again shortly. The wait lets a page that fills in after its
 * address changes (LinkedIn's job list, for one) finish before it's read, and
 * folds a burst of events into one read.
 */
function scheduleRefresh() {
  if (refreshTimer !== undefined) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = undefined;
    accessDeclined = false;
    void refreshPage();
  }, 400);
}

function followThePage() {
  void chrome.windows.getCurrent().then((w) => {
    panelWindowId = w.id;
  });
  chrome.tabs.onActivated.addListener((info) => {
    if (info.windowId === panelWindowId) scheduleRefresh();
  });
  chrome.tabs.onUpdated.addListener((_tabId, change, tab) => {
    if (!tab.active || tab.windowId !== panelWindowId) return;
    if (!change.url && change.status !== 'complete') return;
    // A finished load of the page already on screen (a reload, a late frame)
    // isn't a new page; reading it again would wipe a save or fill in progress.
    if (!change.url && current.kind === 'connected' && current.page.kind === 'read' && current.page.raw.url === tab.url) return;
    scheduleRefresh();
  });
  chrome.permissions.onAdded.addListener(() => scheduleRefresh());
  chrome.permissions.onRemoved.addListener(() => scheduleRefresh());
  // One-click connect finishes in the Weavio tab while the panel stays open:
  // the background worker stores the token, and the panel picks it up here.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[TOKEN_KEY]) return;
    const connectedNow = typeof changes[TOKEN_KEY].newValue === 'string';
    if (connectedNow && current.kind !== 'connected') void boot();
  });
}

// ---------------------------------------------------------------- tailoring

/** The user's format and style, remembered in chrome.storage.local. */
let prefs: TailorPrefs = DEFAULT_PREFS;
/** The tailor for the job on screen, mirrored from chrome.storage.session. */
let tailorFor: { jobId: string; job: TailorJob | null } | null = null;

const FORMAT_LABEL = { pdf: 'PDF', docx: 'Word' } as const;
const MODE_LABEL = { polish: 'Light polish', rewrite: 'Full rewrite' } as const;

function rerender() {
  render(current);
}

async function loadPrefs() {
  prefs = readPrefs((await chrome.storage.local.get(PREFS_KEY))[PREFS_KEY]);
}

async function setPrefs(next: Partial<TailorPrefs>) {
  prefs = { ...prefs, ...next };
  rerender();
  await chrome.storage.local.set({ [PREFS_KEY]: prefs });
}

/** Follow the tailor for this job: what's stored now, then every change. */
async function watchTailor(jobId: string) {
  const stored = await chrome.storage.session.get(tailorKey(jobId));
  tailorFor = { jobId, job: (stored[tailorKey(jobId)] as TailorJob | undefined) ?? null };
  rerender();
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'session' || !tailorFor) return;
  const change = changes[tailorKey(tailorFor.jobId)];
  if (!change) return;
  tailorFor = { ...tailorFor, job: (change.newValue as TailorJob | undefined) ?? null };
  rerender();
});

function startTailor(jobId: string) {
  // Shown at once; the background worker then records the real state.
  tailorFor = { jobId, job: { status: 'running', format: prefs.format, mode: prefs.mode, startedAt: Date.now() } };
  rerender();
  chrome.runtime
    .sendMessage({ type: MSG_TAILOR_START, jobId, format: prefs.format, mode: prefs.mode })
    // The popup may close before the worker answers; the stored state is what counts.
    .catch((error: unknown) => console.warn('[weave] tailor request', error));
}

/** A problem putting the file on the page, shown under the file card. */
let placeNotice: Notice | null = null;

/**
 * Attach the tailored résumé to the application on the job site's own page
 * (dropchip.ts): one click puts it in the résumé field, and a card on the
 * page confirms where it went. Where there's no clear résumé field yet, the
 * card stays so it can be attached from the form or dragged onto an upload
 * box. activeTab covers the tab the icon was clicked on. The popup then
 * closes so the page is in reach.
 */
async function placeOnPage(job: Extract<TailorJob, { status: 'done' }>) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) throw new Error('no active tab');
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: showDropChip,
      args: [{ data: job.data, filename: job.filename, mime: job.mime, attachNow: true }],
    });
    closePopup();
  } catch (error) {
    console.warn('[weave] could not place the résumé on the page', error);
    placeNotice = { tone: 'error', text: 'Weavio can’t reach this page. Download the file and upload it on the site instead.' };
    rerender();
  }
}

function download(job: Extract<TailorJob, { status: 'done' }>) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(fromBase64(job.data))], { type: job.mime }));
  const a = Object.assign(document.createElement('a'), { href: url, download: job.filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function segmented<T extends string>(label: string, options: Record<T, string>, value: T, onPick: (v: T) => void, disabled: boolean) {
  return h(
    'div',
    { class: 'segmented', role: 'group', 'aria-label': label },
    ...(Object.keys(options) as T[]).map((key) => {
      const selected = key === value;
      const el = button(options[key], () => onPick(key), 'choice', disabled);
      el.setAttribute('aria-pressed', String(selected));
      return el;
    }),
  );
}

/** Pro: a résumé tailored to this job, in the format the user picks. */
function tailorSection(saved: CaptureSaved): HTMLElement {
  const job = tailorFor?.jobId === saved.jobId ? tailorFor.job : null;
  const running = isActive(job, Date.now());
  const done = job?.status === 'done' ? job : null;
  const failed = job?.status === 'failed' ? job : null;

  const failure = (() => {
    if (!failed) return null;
    if (failed.code === 'upgrade') return notice({ tone: 'info', text: failed.message });
    if (failed.code === 'no_resume') {
      return h(
        'div',
        { class: 'stack' },
        notice({ tone: 'error', text: failed.message }),
        button('Upload your résumé', () => openWeave('/settings/resume'), 'link'),
      );
    }
    return notice({ tone: 'error', text: failed.message });
  })();

  return h(
    'div',
    { class: 'stack' },
    h('p', { class: 'section-label' }, 'Tailored résumé'),
    segmented('Format', FORMAT_LABEL, prefs.format, (format) => void setPrefs({ format }), running),
    segmented('Style', MODE_LABEL, prefs.mode, (mode) => void setPrefs({ mode }), running),
    done
      ? h(
          'div',
          { class: 'card file' },
          h('p', { class: 'file-name' }, done.filename),
          h(
            'p',
            { class: 'muted small' },
            [FORMAT_LABEL[done.format], MODE_LABEL[done.mode], done.atsScore !== null ? `ATS match ${done.atsScore}` : null]
              .filter(Boolean)
              .join(' · '),
          ),
          h(
            'div',
            { class: 'row' },
            button('Attach to this application', () => void placeOnPage(done)),
            button('Download', () => download(done), 'secondary'),
          ),
          h('p', { class: 'muted small' }, 'Puts it straight into the application’s résumé field on this page.'),
        )
      : null,
    done && placeNotice ? notice(placeNotice) : null,
    failure,
    button(
      running ? 'Tailoring…' : done ? `Tailor again as ${FORMAT_LABEL[prefs.format]}` : 'Tailor my résumé',
      () => startTailor(saved.jobId),
      done ? 'secondary' : 'primary',
      running,
    ),
    running
      ? h(
          'p',
          { class: 'muted small center', role: 'status' },
          IN_SIDE_PANEL
            ? 'About a minute. It keeps going if you close this panel, and the file is here when you come back to this job.'
            : 'About a minute. You can close this popup; it keeps going, and the file is here when you reopen it.',
        )
      : null,
  );
}

// ---------------------------------------------------------------- autofill

function setFill(fill: FillState) {
  if (current.kind === 'connected') render({ ...current, fill });
}

/** Runs in the page, after autofill.js has defined the filler there. */
function runFill(profile: ApplicationProfileData) {
  const fill = globalThis.weaveFillApplication;
  if (!fill) throw new Error('The autofill script did not load.');
  return fill(profile);
}

/**
 * Fill the application form on the active tab. The filler is injected only
 * now, on the user's click, and fills empty fields it is sure of; it never
 * submits. The panel or popup stays open to show what it filled.
 */
async function fillCurrent() {
  if (current.kind !== 'connected') return;
  const token = await getToken();
  if (!token) {
    render({ kind: 'disconnected' });
    return;
  }
  setFill({ kind: 'filling' });
  const result = await fetchProfile(API_BASE, token);
  if (result.kind !== 'ok') {
    const n = await apiFailure(result);
    if (n) setFill({ kind: 'failed', notice: n });
    return;
  }
  if (!result.profile) {
    setFill({ kind: 'no_profile' });
    return;
  }
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) throw new Error('no active tab');
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['autofill.js'] });
    const [ran] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: runFill, args: [result.profile] });
    const report = ran?.result as FillReport | undefined;
    if (!report) throw new Error('no report from the page');
    setFill({ kind: 'filled', report });
  } catch (error) {
    console.warn('[weave] autofill', error);
    setFill({
      kind: 'failed',
      notice: { tone: 'error', text: 'Weavio couldn’t fill this page. If the form sits inside a frame, open it on its own page and try again.' },
    });
  }
}

/** Fill in the application: the button, then what was filled. */
function fillSection(fill: FillState): HTMLElement {
  const busy = fill.kind === 'filling';
  const filled = fill.kind === 'filled' ? fill.report.filled : null;

  const outcome = (() => {
    switch (fill.kind) {
      case 'no_profile':
        return h(
          'div',
          { class: 'stack' },
          notice({ tone: 'info', text: 'Add your application details in Weavio first. Autofill uses what you save there.' }),
          button('Add my details', () => openWeave('/settings/applications'), 'link'),
        );
      case 'failed':
        return notice(fill.notice);
      case 'filled':
        if (fill.report.filled.length === 0) {
          return notice({
            tone: 'info',
            text: 'Nothing here to fill. If the application opens after you click Apply, open it and try again.',
          });
        }
        return h(
          'div',
          { class: 'card' },
          h('p', { class: 'small' }, `Filled ${fill.report.filled.length} ${fill.report.filled.length === 1 ? 'field' : 'fields'}. Check them before you submit.`),
          h(
            'ul',
            { class: 'filled-list' },
            ...fill.report.filled.map((f) =>
              h('li', {}, h('span', { class: 'filled-label', title: f.label }, f.label), h('span', { class: 'filled-value' }, f.value)),
            ),
          ),
          h('p', { class: 'muted small' }, 'Anything Weavio wasn’t sure of is left for you. It never submits the form.'),
        );
      default:
        return null;
    }
  })();

  return h(
    'div',
    { class: 'stack' },
    h('p', { class: 'section-label' }, 'Application'),
    outcome,
    button(
      busy ? 'Filling…' : filled ? 'Fill again' : 'Fill in my details',
      () => void fillCurrent(),
      filled && filled.length > 0 ? 'secondary' : 'primary',
      busy,
    ),
    filled ? button('Edit my details', () => openWeave('/settings/applications'), 'link') : null,
  );
}

/** The privacy policy, in a new tab. */
function privacyLink(): HTMLElement {
  const link = h('a', { class: 'privacy', href: PRIVACY_URL, target: '_blank', rel: 'noopener' }, 'Privacy');
  link.addEventListener('click', (e) => {
    e.preventDefault();
    void chrome.tabs.create({ url: PRIVACY_URL });
  });
  return link;
}

/** The page's job and its Save, or a form in their place. */
function onThisPage(view: Extract<View, { kind: 'connected' }>): Child[] {
  if (draft?.mode === 'manual') return [manualForm(draft)];
  if (view.save.kind === 'saved') return [savedCard(view.save), saveControls(view.page, view.save)];
  if (draft?.mode === 'edit' && view.page.kind === 'read') return [editForm(draft)];
  const add = button('Add a job by hand', () => startManual(view.page), 'link');
  add.classList.add('btn-inline');
  return [pageCard(view.page), saveControls(view.page, view.save), view.page.kind === 'reading' ? null : add];
}

function body(view: View): HTMLElement {
  switch (view.kind) {
    case 'checking':
      return h('section', { class: 'body' }, h('p', { class: 'muted' }, 'Checking your connection…'));

    case 'connected': {
      const who = view.email ?? view.name ?? 'your Weavio account';
      return h(
        'section',
        { class: 'body' },
        h(
          'p',
          { class: 'status' },
          h('span', { class: 'dot', 'aria-hidden': 'true' }),
          'Connected as ',
          h('b', { class: 'who' }, who),
        ),
        h(
          'div',
          { class: 'group' },
          h('p', { class: 'section-label' }, draft?.mode === 'manual' ? 'Add a job' : 'On this page'),
          ...onThisPage(view),
        ),
        view.save.kind === 'saved' ? h('div', { class: 'group' }, tailorSection(view.save.saved)) : null,
        view.page.kind === 'read' ? h('div', { class: 'group' }, fillSection(view.fill)) : null,
        h(
          'footer',
          { class: 'footer' },
          button('Disconnect this browser', () => void disconnect(), 'link'),
          anySite ? button('Stop reading other sites', revokeAnySite, 'link') : null,
          privacyLink(),
        ),
      );
    }

    case 'unreachable':
      return h(
        'section',
        { class: 'body' },
        notice(view.notice),
        h(
          'div',
          { class: 'row' },
          button('Try again', () => void boot()),
          button('Disconnect', () => void disconnect(), 'secondary'),
        ),
      );

    case 'disconnected':
      // One click everywhere. Chrome and Edge never show the paste form:
      // "token" means nothing to someone who just wants to save jobs. Firefox
      // keeps it as a fallback behind a small link, since its connect runs in
      // a separate window that can fail in ways Chrome's can't.
      if (!view.paste) {
        return h(
          'section',
          { class: 'body' },
          h('h1', { class: 'title' }, 'Connect this browser'),
          h(
            'p',
            { class: 'muted small' },
            CONNECT_IN_WINDOW
              ? 'Save jobs to Weavio from any job site. Connecting opens a Weavio window. If you’re signed in, it takes one click.'
              : 'Save jobs to Weavio from any job site. Connecting opens Weavio in a new tab. If you’re signed in, it takes one click.',
          ),
          notice(view.notice),
          h(
            'div',
            { class: 'stack' },
            button('Connect with Weavio', openConnect),
            CONNECT_IN_WINDOW
              ? button('Trouble connecting? Paste a token instead', () => render({ kind: 'disconnected', paste: true }), 'link')
              : null,
          ),
          privacyLink(),
        );
      }
    // falls through: the paste form
    case 'connecting': {
      const busy = view.kind === 'connecting';
      const input = h('input', {
        id: 'token',
        type: 'password',
        autocomplete: 'off',
        spellcheck: 'false',
        placeholder: 'wv_ext_…',
        'aria-describedby': 'token-help',
      }) as HTMLInputElement;
      input.value = view.draft ?? '';
      input.disabled = busy;
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') void connect(input.value);
      });
      queueMicrotask(() => input.focus());

      return h(
        'section',
        { class: 'body' },
        h('h1', { class: 'title' }, 'Paste a token'),
        h(
          'p',
          { class: 'muted small', id: 'token-help' },
          'Get a token from Weavio (Settings → Extension), then paste it here. Each browser gets its own, and you can revoke it any time.',
        ),
        h('label', { class: 'label', for: 'token' }, 'Extension token'),
        input,
        view.kind === 'disconnected' ? notice(view.notice) : null,
        h(
          'div',
          { class: 'row' },
          button(busy ? 'Connecting…' : 'Connect', () => void connect(input.value), 'primary', busy),
          button('Get a token', openSettings, 'link'),
        ),
        busy ? null : button('← Back to one-click connect', () => render({ kind: 'disconnected' }), 'link'),
      );
    }
  }
}

async function connect(raw: string) {
  const token = raw.trim();
  if (!token) {
    render({ kind: 'disconnected', paste: true, notice: { tone: 'error', text: 'Paste your token first.' } });
    return;
  }
  render({ kind: 'connecting', draft: token });
  const result = await fetchMe(API_BASE, token);
  if (result.kind === 'ok') {
    await setToken(token);
    await showConnected(result.email, result.name);
  } else {
    render({ kind: 'disconnected', paste: true, notice: failureNotice(result), draft: token });
  }
}

async function disconnect() {
  await clearToken();
  render({
    kind: 'disconnected',
    notice: {
      tone: 'info',
      text: 'Disconnected. To remove this browser from your Weavio account too, go to Settings → Extension.',
    },
  });
}

/** On open: verify a stored token, so a revoked one is caught immediately. */
async function boot() {
  if (IN_SIDE_PANEL) document.documentElement.classList.add('panel');
  await loadPrefs();
  const token = await getToken();
  if (!token) {
    render({ kind: 'disconnected' });
    return;
  }
  render({ kind: 'checking' });
  const result = await fetchMe(API_BASE, token);
  if (result.kind === 'ok') {
    await showConnected(result.email, result.name);
  } else if (result.kind === 'auth' || result.kind === 'malformed') {
    // The token is dead; forget it so the next open starts clean.
    await clearToken();
    render({
      kind: 'disconnected',
      notice: {
        tone: 'error',
        text: 'This browser was disconnected from your Weavio account. Connect again to keep saving jobs.',
      },
    });
  } else {
    // Offline or a server blip: keep the token and let the user retry.
    render({ kind: 'unreachable', notice: failureNotice(result) });
  }
}

if (IN_SIDE_PANEL) followThePage();
void boot();

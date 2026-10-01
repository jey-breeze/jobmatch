/**
 * The tailored résumé, on the job site's own page (extension plan Step 2.6).
 *
 * Injected on click (`activeTab` + `scripting`, like collect.ts), so it must be
 * self-contained: no imports, no module scope. It adds a small card in the
 * corner of the page, inside a shadow root so the site's styles can't reach it.
 *
 * One click: the popup's **Attach to this application** injects this with
 * `attachNow`, so the file goes straight into the résumé field and the card
 * only confirms where it went. When the page has no résumé field yet (the
 * posting rather than its form) or none clearly is one, the card stays with
 * three ways to get the file in:
 *
 * - **Attach to this application** puts the file into the page's résumé upload
 *   field directly. It picks the field whose label or surroundings say résumé
 *   or CV and not cover letter, transcript, portfolio or photo; if nothing
 *   clearly matches, it says so instead of guessing. Verified live 2026-09-24:
 *   Greenhouse, Lever and Ashby all take the file as if the user had chosen it
 *   (Greenhouse and Ashby hide their inputs as 1x1 behind buttons, so there is
 *   nothing to drop onto; Ashby also has autofill and cover-letter uploaders,
 *   which it correctly skips).
 * - **Drag the card** onto an upload box: the page gets a user-initiated drop
 *   carrying the file, for sites with a real dropzone.
 * - **Download**, which always works.
 *
 * Nothing is ever submitted: the user reviews the form and clicks the site's
 * own submit button.
 */

export interface DropChipFile {
  /** The file, base64. */
  data: string;
  filename: string;
  mime: string;
  /** Attach on arrival, so one click in the popup does it. */
  attachNow?: boolean;
}

export type AttachOutcome = { attached: true; field: string } | { attached: false; reason: 'none' | 'unclear' };

export function showDropChip(input: DropChipFile): { ok: true; outcome: AttachOutcome | null } {
  const HOST_ID = 'weave-dropchip';
  document.getElementById(HOST_ID)?.remove();

  const binary = atob(input.data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const file = new File([bytes], input.filename, { type: input.mime });

  const RESUME = /r[eé]sum[eé]|\bcv\b|curriculum/i;
  const NOT_RESUME = /cover|letter|transcript|portfolio|writing|sample|photo|headshot|picture|avatar|certificat|reference/i;
  const AUTOFILL = /autofill|auto-fill|parse/i;

  /** The text around one file input: its label, and its own part of the form. */
  function describe(field: HTMLInputElement): { own: string; around: string } {
    const own = [field.id, field.name, field.getAttribute('aria-label') ?? ''].join(' ');
    const labels = field.labels ? Array.from(field.labels, (l) => l.innerText).join(' ') : '';
    // Climb while the ancestor holds no other file input: that stretch of the
    // form belongs to this field alone.
    let box: HTMLElement = field;
    for (let el = field.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.querySelectorAll('input[type="file"]').length > 1) break;
      box = el;
    }
    return { own, around: `${labels} ${(box.innerText ?? '').slice(0, 300)}` };
  }

  function score(field: HTMLInputElement): number {
    if (field.disabled) return -Infinity;
    const accept = field.accept.toLowerCase();
    const extension = input.filename.split('.').pop()?.toLowerCase() ?? '';
    if (accept && !accept.includes(extension) && !accept.includes(input.mime)) return -Infinity;
    const { own, around } = describe(field);
    let s = 0;
    if (RESUME.test(own)) s += 3;
    if (RESUME.test(around)) s += 2;
    if (NOT_RESUME.test(own) || NOT_RESUME.test(around)) s -= 5;
    // Ashby's "Autofill from resume" uploader fills the form; the résumé field
    // is the one the application keeps.
    if (AUTOFILL.test(own) || AUTOFILL.test(around)) s -= 2;
    return s;
  }

  function attach(): AttachOutcome {
    const fields = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
    if (fields.length === 0) return { attached: false, reason: 'none' };
    const ranked = fields
      .map((field) => ({ field, score: score(field) }))
      .filter((r) => r.score > -Infinity)
      .sort((a, b) => b.score - a.score);
    // A clear résumé field, or the only file field on a page with no other.
    const pick = ranked[0] && (ranked[0].score > 0 || (fields.length === 1 && ranked[0].score === 0)) ? ranked[0].field : null;
    if (!pick) return { attached: false, reason: 'unclear' };

    const transfer = new DataTransfer();
    transfer.items.add(file);
    pick.files = transfer.files;
    pick.dispatchEvent(new Event('input', { bubbles: true }));
    pick.dispatchEvent(new Event('change', { bubbles: true }));
    // The field's own label ("Resume/CV"), not the whole box around it.
    const labelText = pick.labels ? Array.from(pick.labels, (l) => l.innerText).join('\n') : '';
    const firstLine = (text: string) =>
      text
        .split('\n')
        .map((line) => line.replace(/[✱*]/g, '').trim())
        .find(Boolean) ?? '';
    // No label (Workday's upload box): the nearest text above the field, not
    // the first line of the whole region, which is often the page's heading.
    let nearest = '';
    for (let el = pick.parentElement; el && el !== document.body && !nearest; el = el.parentElement) {
      nearest = firstLine(el.innerText ?? '');
    }
    const label = (firstLine(labelText) || nearest).slice(0, 40) || 'the upload field';
    return { attached: true, field: label };
  }

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      .card {
        --bg: #ffffff; --fg: #2a2320; --muted: #6b615a; --border: #ebe1d6; --accent: #c65d3b; --ok: #3f7d5e;
        width: 272px; box-sizing: border-box; padding: 12px 14px; border-radius: 14px;
        background: var(--bg); color: var(--fg); border: 1px solid var(--border);
        box-shadow: 0 10px 30px rgba(42, 35, 32, 0.18);
        font: 13px/1.4 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
        cursor: grab; user-select: none;
      }
      @media (prefers-color-scheme: dark) {
        .card { --bg: #241e1a; --fg: #f5ede6; --muted: #b0a398; --border: #3a302a; --accent: #e7714b; --ok: #6fb48d; }
      }
      .card:active { cursor: grabbing; }
      .top { display: flex; align-items: center; gap: 8px; }
      .mark { width: 14px; height: 14px; border-radius: 4px; background: var(--accent); flex: none; }
      .title { font-weight: 650; flex: 1; }
      .close { all: unset; cursor: pointer; color: var(--muted); font-size: 16px; line-height: 1; padding: 2px 4px; }
      .file { margin: 8px 0 2px; font-weight: 600; overflow-wrap: anywhere; }
      .hint { margin: 0 0 10px; color: var(--muted); font-size: 12px; }
      .row { display: flex; gap: 6px; }
      .btn { all: unset; box-sizing: border-box; cursor: pointer; text-align: center; font-size: 12.5px; font-weight: 600;
             padding: 6px 10px; border-radius: 9px; border: 1px solid var(--border); color: var(--fg); background: var(--bg); }
      .btn.primary { flex: 1; color: #fff; background: var(--accent); border-color: var(--accent); }
      .btn:focus-visible, .close:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .status { margin: 8px 0 0; font-size: 12px; }
      .status.ok { color: var(--ok); }
      .status.warn { color: var(--muted); }
    </style>
    <div class="card" draggable="true" role="group" aria-label="Your tailored résumé">
      <div class="top"><span class="mark" aria-hidden="true"></span><span class="title">Your tailored résumé</span>
        <button class="close" type="button" aria-label="Close">×</button></div>
      <p class="file"></p>
      <p class="hint">Attach puts it in the application's résumé field. You can also drag this card onto an upload box.</p>
      <div class="row">
        <button class="btn primary attach" type="button">Attach to this application</button>
        <a class="btn download">Download</a>
      </div>
      <p class="status" role="status" hidden></p>
    </div>`;

  const card = root.querySelector('.card') as HTMLElement;
  (root.querySelector('.file') as HTMLElement).textContent = input.filename;
  const status = root.querySelector('.status') as HTMLElement;
  const say = (text: string, tone: 'ok' | 'warn') => {
    status.textContent = text;
    status.className = `status ${tone}`;
    status.hidden = false;
  };

  card.addEventListener('dragstart', (event) => {
    event.dataTransfer?.items.add(file);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
  });

  const hint = root.querySelector('.hint') as HTMLElement;
  const attachButton = root.querySelector('.attach') as HTMLElement;
  const title = root.querySelector('.title') as HTMLElement;
  const report = (outcome: AttachOutcome) => {
    if (outcome.attached) {
      // Done: the card becomes a receipt. Download stays as a spare copy.
      title.textContent = 'Résumé attached';
      hint.hidden = true;
      attachButton.remove();
      say(`Added to “${outcome.field}”. Check it shows there before you submit.`, 'ok');
    } else if (outcome.reason === 'none') {
      // The message says what to do; the general hint would repeat it.
      hint.hidden = true;
      say(
        /(^|\.)myworkday(jobs|site)\.com$/.test(location.hostname)
          ? 'On Workday, click Apply, choose Autofill with Resume and sign in, then attach it from here. Workday fills most of the form from it.'
          : 'No upload field on this page yet. Open the application form and attach from there, or drag this card onto it.',
        'warn',
      );
    } else {
      hint.hidden = true;
      say('Couldn’t tell which field is the résumé. Drag this card onto the right upload box.', 'warn');
    }
  };
  attachButton.addEventListener('click', () => report(attach()));

  const url = URL.createObjectURL(file);
  const link = root.querySelector('.download') as HTMLAnchorElement;
  link.href = url;
  link.download = input.filename;

  root.querySelector('.close')?.addEventListener('click', () => {
    URL.revokeObjectURL(url);
    host.remove();
  });

  document.documentElement.append(host);
  const outcome = input.attachNow ? attach() : null;
  if (outcome) report(outcome);
  return { ok: true, outcome };
}

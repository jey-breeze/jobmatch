import type { ApplicationProfileData } from '../../../src/lib/ext/protocol';
import {
  answerFor,
  classifyField,
  declineOption,
  isPlaceholder,
  placeOption,
  textFor,
  valueOption,
  yesNoOption,
  type FieldDescriptor,
  type FieldKind,
  type TextKind,
} from './fields';

/**
 * Fills an application form from the user's application profile (extension
 * plan Step 3.2). Runs in the page, loaded on click (autofill/index.ts); the
 * decisions are fields.ts's, this is the DOM work.
 *
 * Assistive, never autonomous: only empty fields are filled (nothing the user
 * typed is overwritten), anything unclear is left alone, and nothing is ever
 * submitted. Filled fields get a soft outline until the user focuses them, so
 * the review is easy.
 *
 * Handles text inputs and textareas, native selects, radio groups,
 * react-select style comboboxes (Greenhouse's dropdowns: open the control with
 * a full pointer and mouse click sequence, read the options, click the one that
 * answers; focus alone doesn't open them when the popup has focus), and list
 * buttons (`aria-haspopup="listbox"`, Workday's dropdowns: the button shows
 * "Select One" until a choice is made, and a click renders the options). Only
 * the top frame: a form inside another site's iframe is out of reach of
 * activeTab.
 */

export interface FillReport {
  /** What was filled, labelled as the form labels it. */
  filled: { label: string; value: string }[];
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').replace(/[*✱]/g, '').trim();

function textOfIds(ids: string | null): string {
  if (!ids) return '';
  return ids
    .split(/\s+/)
    .map((id) => document.getElementById(id)?.innerText ?? '')
    .join(' ');
}

/** Laid out on the page (not display:none, itself or above). */
const rendered = (el: Element) => el.getClientRects().length > 0;

/**
 * A label's own words: without the controls inside it (a select nested in its
 * label would read as "Country Select... Canada United States") or hidden
 * helper text (Lever's "No location found" and "Loading").
 */
function labelText(label: HTMLElement): string {
  const words: string[] = [];
  const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || parent.closest('input, select, textarea, button, [role="listbox"]') || !rendered(parent)) continue;
    words.push(node.textContent ?? '');
  }
  return words.join(' ');
}

const CONTROLS = 'input:not([type="hidden"]), select, textarea';

/**
 * The title of the smallest container holding only this control: forms whose
 * label points elsewhere (Ashby's `for="_systemfield_location"` on an input
 * with no id) still title the question beside it.
 */
function containerLabelOf(el: HTMLElement): string {
  let box = el.parentElement;
  for (let depth = 0; box && box !== document.body && depth < 5; depth++, box = box.parentElement) {
    if (box.querySelectorAll(CONTROLS).length > 1) return '';
    const title = box.querySelector('label, legend');
    if (title instanceof HTMLElement) return labelText(title);
  }
  return '';
}

/** The question a person reads for this field. */
function labelOf(el: HTMLElement): string {
  const field = el as HTMLInputElement;
  const fromLabels = field.labels ? Array.from(field.labels, labelText).join(' ') : '';
  // A fieldset's legend names the field only when the fieldset holds just this
  // one (Greenhouse groups Country and Phone under one "Phone" legend).
  const fieldset = el.closest('fieldset');
  const soleInFieldset = fieldset && fieldset.querySelectorAll(CONTROLS).length === 1;
  const text =
    clean(fromLabels) ||
    clean(textOfIds(el.getAttribute('aria-labelledby'))) ||
    clean(el.getAttribute('aria-label')) ||
    (soleInFieldset ? clean(fieldset.querySelector('legend')?.textContent) : '') ||
    clean(containerLabelOf(el));
  return text.slice(0, 200);
}

/** A radio group's question: its fieldset legend or labelled container, not one option's label. */
function groupLabelOf(radio: HTMLInputElement): string {
  const group = radio.closest('[role="radiogroup"], fieldset');
  const text =
    clean(group?.querySelector('legend')?.textContent) ||
    clean(textOfIds(group?.getAttribute('aria-labelledby') ?? null)) ||
    clean(group?.getAttribute('aria-label'));
  if (text) return text.slice(0, 200);
  // No markup naming the group: the text before the options in the smallest
  // container holding the whole group.
  const name = radio.name;
  for (let el = radio.parentElement; el && el !== document.body; el = el.parentElement) {
    const radios = el.querySelectorAll(`input[type="radio"][name="${CSS.escape(name)}"]`);
    const all = document.querySelectorAll(`input[type="radio"][name="${CSS.escape(name)}"]`);
    if (radios.length === all.length) {
      const first = clean(el.innerText.split('\n').find((line) => clean(line).length > 3));
      return first.slice(0, 200);
    }
  }
  return '';
}

function describe(el: HTMLElement, type: string): FieldDescriptor {
  const input = el as HTMLInputElement;
  return {
    label: labelOf(el),
    name: input.name ?? '',
    id: el.id ?? '',
    placeholder: input.placeholder ?? '',
    autocomplete: el.getAttribute('autocomplete') ?? '',
    type,
  };
}

function visible(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  const style = getComputedStyle(el);
  return rect.width > 1 && rect.height > 1 && style.visibility !== 'hidden' && style.display !== 'none';
}

function mark(el: HTMLElement) {
  const target = (el.closest('[class*="control"]') as HTMLElement | null) ?? el;
  const previous = target.style.boxShadow;
  target.style.boxShadow = '0 0 0 2px rgba(63, 125, 94, 0.55)';
  const clear = () => {
    target.style.boxShadow = previous;
    el.removeEventListener('focus', clear);
  };
  el.addEventListener('focus', clear);
}

/** Sets a value the way typing does, so React and friends register it. */
function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function fillText(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  el.focus();
  setValue(el, value);
  el.dispatchEvent(new Event('blur', { bubbles: true }));
  el.blur();
  mark(el);
}

type Pick = (options: string[]) => number | null;

/** How to answer a field of this kind from the profile, as an option picker. */
function pickerFor(kind: FieldKind, profile: ApplicationProfileData): { pick: Pick; filter: string | null; shown: string } | null {
  if (kind === 'self_id') {
    return profile.eeo_decline ? { pick: declineOption, filter: null, shown: 'Prefer not to answer' } : null;
  }
  if (kind === 'work_authorized' || kind === 'needs_sponsorship' || kind === 'willing_to_relocate') {
    const yes = answerFor(kind, profile);
    return yes === null ? null : { pick: (o) => yesNoOption(o, yes), filter: null, shown: yes ? 'Yes' : 'No' };
  }
  // City and location pickers search places ("San Francisco, California,
  // United States"): type the city, then take the place in the right region.
  if (kind === 'location' || kind === 'city') {
    const { city, region } = profile;
    if (!city) return null;
    const exact = kind === 'city' ? city : textFor('location', profile) ?? city;
    return {
      pick: (o) => valueOption(o, exact) ?? placeOption(o, city, region),
      filter: city,
      shown: exact,
    };
  }
  const value = textFor(kind, profile);
  return value ? { pick: (o) => valueOption(o, value), filter: value, shown: value } : null;
}

function fillSelect(select: HTMLSelectElement, pick: Pick): string | null {
  const options = Array.from(select.options);
  const index = pick(options.map((o) => o.text));
  if (index === null) return null;
  select.focus();
  select.value = options[index].value;
  select.dispatchEvent(new Event('input', { bubbles: true }));
  select.dispatchEvent(new Event('change', { bubbles: true }));
  select.blur();
  mark(select);
  return options[index].text.trim();
}

function fillRadios(radios: HTMLInputElement[], pick: Pick): string | null {
  const texts = radios.map((r) => clean(r.labels ? Array.from(r.labels, labelText).join(' ') : r.value) || r.value);
  const index = pick(texts);
  if (index === null) return null;
  radios[index].click();
  mark(radios[index]);
  return texts[index];
}

/**
 * The options showing now. Only one menu is open at a time, and menus are
 * often portalled away from their control, so read every visible option,
 * leaving out widgets that keep a hidden list in the page (the phone field's
 * country-code picker).
 */
function openOptions(input: HTMLInputElement): HTMLElement[] {
  const listbox = document.getElementById(input.getAttribute('aria-controls') ?? '');
  const scope: ParentNode = listbox ?? document;
  return Array.from(scope.querySelectorAll<HTMLElement>('[role="option"]')).filter(
    (o) => o.offsetParent !== null && !o.closest('.iti'),
  );
}

/**
 * A react-select style combobox (Greenhouse's dropdowns). It opens on a full
 * click of the control: pointer and mouse down, up, then click. Focus events
 * can't be relied on, since the extension popup holds focus while this runs.
 * Typing filters, which place pickers need (they search as you type).
 */
async function fillCombobox(input: HTMLInputElement, pick: Pick, filter: string | null): Promise<string | null> {
  const control = (input.closest('[class*="control"]') as HTMLElement | null) ?? input.parentElement;
  if (!control) return null;
  const texts = (options: HTMLElement[]) => options.map((o) => clean(o.innerText));

  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'] as const) {
    const Ctor = type.startsWith('pointer') ? PointerEvent : MouseEvent;
    control.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, button: 0 }));
  }
  await wait(250);
  let options = openOptions(input);
  let index = pick(texts(options));

  if (index === null && filter) {
    setValue(input, filter);
    for (let tries = 0; index === null && tries < 9; tries++) {
      await wait(250);
      options = openOptions(input);
      index = pick(texts(options));
    }
  }

  if (index === null) {
    if (filter) setValue(input, '');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    input.blur();
    return null;
  }
  const chosen = options[index];
  const text = clean(chosen.innerText);
  chosen.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  chosen.click();
  await wait(150);
  input.blur();
  mark(input);
  return text;
}

/** Every element laid out on the page now. */
function renderedNow(): Set<Element> {
  return new Set(Array.from(document.body.querySelectorAll('*')).filter(rendered));
}

/**
 * Suggestions that appeared since `before`: options by role, else one-line
 * items in a list of several.
 */
function newSuggestions(before: Set<Element>, input: HTMLElement): HTMLElement[] {
  // HTML only: an icon's SVG has no innerText.
  const fresh = Array.from(document.body.querySelectorAll('*')).filter(
    (el): el is HTMLElement =>
      el instanceof HTMLElement && !before.has(el) && rendered(el) && !el.contains(input) && !(el instanceof HTMLInputElement),
  );
  const options = fresh.filter((el) => el.getAttribute('role') === 'option');
  if (options.length > 0) return options;
  return fresh.filter((el) => {
    const text = el.innerText.trim();
    return text !== '' && !text.includes('\n') && Boolean(el.parentElement?.innerText.trim().includes('\n'));
  });
}

function chooseOption(option: HTMLElement) {
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'] as const) {
    const Ctor = type.startsWith('pointer') ? PointerEvent : MouseEvent;
    option.dispatchEvent(new Ctor(type, { bubbles: true, cancelable: true, button: 0 }));
  }
}

/**
 * A plain text box for where the user lives. Many search places as you type
 * (Lever's "Current location") and clear themselves on blur unless a
 * suggestion is chosen, so type like a person, pick the suggestion in the
 * right region, and count the field filled only if a value stays.
 */
async function fillPlaceText(input: HTMLInputElement, text: string, pick: Pick): Promise<string | null> {
  const before = renderedNow();
  input.focus();
  setValue(input, text);
  // Some search on key events, not input events.
  const key = text.slice(-1);
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }));

  let suggestions: HTMLElement[] = [];
  let index: number | null = null;
  for (let tries = 0; index === null && tries < 10; tries++) {
    await wait(250);
    suggestions = newSuggestions(before, input);
    index = pick(suggestions.map((o) => clean(o.innerText)));
    // Nothing appearing after a second: a plain box, not a search.
    if (tries >= 3 && suggestions.length === 0) break;
  }
  if (index !== null) chooseOption(suggestions[index]);
  else if (suggestions.length > 0) {
    // It searched but none is this place: leave the field for the user.
    setValue(input, '');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
  }
  await wait(150);
  input.dispatchEvent(new Event('blur', { bubbles: true }));
  input.blur();
  await wait(100);
  const kept = clean(input.value);
  if (!kept) return null;
  mark(input);
  return kept;
}

/**
 * A list button (`aria-haspopup="listbox"`): Workday's dropdowns, and other
 * design systems'. Opened with a full click; its options are `role="option"`,
 * in the listbox it controls or rendered fresh anywhere on the page. A long
 * list that only renders what's in view may not show the answer, in which case
 * it's closed and left for the user.
 */
async function fillListbox(button: HTMLElement, pick: Pick): Promise<string | null> {
  const before = renderedNow();
  chooseOption(button);
  const optionsNow = (): HTMLElement[] => {
    const owned = document.getElementById(button.getAttribute('aria-controls') ?? '');
    const scope = owned ? Array.from(owned.querySelectorAll<HTMLElement>('[role="option"]')) : [];
    const shown = scope.filter(rendered);
    return shown.length ? shown : newSuggestions(before, button).filter((el) => el.getAttribute('role') === 'option');
  };

  let options: HTMLElement[] = [];
  let index: number | null = null;
  for (let tries = 0; index === null && tries < 8; tries++) {
    await wait(200);
    options = optionsNow();
    index = pick(options.map((o) => clean(o.innerText)));
    if (tries >= 3 && options.length === 0) break;
  }
  if (index === null) {
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true }));
    return null;
  }
  const text = clean(options[index].innerText);
  chooseOption(options[index]);
  await wait(200);
  // Count it only if the button now shows a choice.
  if (isPlaceholder(clean(button.innerText))) return null;
  mark(button);
  return text;
}

/** A combobox that already shows a choice: react-select's value chip, or text in the box. */
function comboHasValue(input: HTMLInputElement): boolean {
  const control = input.closest('[class*="control"]');
  return Boolean(control?.querySelector('[class*="single-value"], [class*="multi-value"]')) || input.value.trim() !== '';
}

export async function fillApplication(profile: ApplicationProfileData): Promise<FillReport> {
  const filled: FillReport['filled'] = [];
  const note = (el: HTMLElement, value: string, labelOverride?: string) =>
    filled.push({ label: labelOverride || labelOf(el) || el.getAttribute('name') || 'a field', value });

  // Text inputs, textareas and native selects, in page order.
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('input, textarea, select'))) {
    const input = el as HTMLInputElement;
    if (input.disabled || input.readOnly) continue;
    // Widgets' own helpers (react-select's hidden "required" input) are out of
    // the tab order and hidden from assistive tech; a person never fills them.
    if (el.tabIndex < 0 || el.closest('[aria-hidden="true"]')) continue;
    if (el instanceof HTMLInputElement && (input.type === 'radio' || input.type === 'checkbox')) continue;
    const isCombo = el.getAttribute('role') === 'combobox' && el instanceof HTMLInputElement;
    if (!visible(isCombo ? ((el.closest('[class*="control"]') as HTMLElement | null) ?? el) : el)) continue;

    const type = el instanceof HTMLSelectElement ? 'select' : el instanceof HTMLTextAreaElement ? 'textarea' : isCombo ? 'combobox' : input.type;
    const kind = classifyField(describe(el, type));
    if (!kind) continue;

    if (el instanceof HTMLSelectElement) {
      if (el.value && el.selectedIndex > 0) continue;
      const how = pickerFor(kind, profile);
      const chosen = how ? fillSelect(el, how.pick) : null;
      if (chosen) note(el, chosen);
    } else if (isCombo) {
      if (comboHasValue(input)) continue;
      const how = pickerFor(kind, profile);
      const chosen = how ? await fillCombobox(input, how.pick, how.filter) : null;
      if (chosen) note(el, chosen);
    } else {
      if ((el as HTMLInputElement | HTMLTextAreaElement).value.trim()) continue;
      // A free-text box never gets "Yes"; questions are answered by choosing.
      const text = kind === 'self_id' || kind === 'work_authorized' || kind === 'needs_sponsorship' || kind === 'willing_to_relocate'
        ? null
        : textFor(kind as TextKind, profile);
      if (text && (kind === 'location' || kind === 'city') && el instanceof HTMLInputElement) {
        const how = pickerFor(kind, profile);
        const kept = how ? await fillPlaceText(el, text, how.pick) : null;
        if (kept) note(el, kept);
      } else if (text) {
        fillText(el as HTMLInputElement | HTMLTextAreaElement, text);
        note(el, text);
      }
    }
  }

  // List-button dropdowns (Workday's): only those still showing their
  // placeholder, so nothing the user chose is changed.
  for (const button of Array.from(document.querySelectorAll<HTMLElement>('button[aria-haspopup="listbox"]'))) {
    if ((button as HTMLButtonElement).disabled || button.closest('[aria-hidden="true"]') || !visible(button)) continue;
    if (!isPlaceholder(clean(button.innerText))) continue;
    const kind = classifyField(describe(button, 'listbox'));
    const how = kind ? pickerFor(kind, profile) : null;
    const chosen = how ? await fillListbox(button, how.pick) : null;
    if (chosen) note(button, chosen);
  }

  // Radio groups, one question each.
  const groups = new Map<string, HTMLInputElement[]>();
  for (const radio of Array.from(document.querySelectorAll<HTMLInputElement>('input[type="radio"]'))) {
    if (!radio.name || radio.disabled || radio.closest('[aria-hidden="true"]')) continue;
    // Styled radios often hide the input itself and show its label instead.
    const shown = visible(radio) || Array.from(radio.labels ?? []).some(visible);
    if (!shown) continue;
    groups.set(radio.name, [...(groups.get(radio.name) ?? []), radio]);
  }
  for (const radios of groups.values()) {
    if (radios.some((r) => r.checked)) continue;
    const label = groupLabelOf(radios[0]);
    const kind = classifyField({ label, name: radios[0].name, id: '', placeholder: '', autocomplete: '', type: 'radio' });
    const how = kind ? pickerFor(kind, profile) : null;
    const chosen = how ? fillRadios(radios, how.pick) : null;
    if (chosen) note(radios[0], chosen, label);
  }

  return { filled };
}

import { describe, expect, it } from 'vitest';
import type { PageJob } from '../page-job';
import { corrected, editsFrom, emptyManual, fieldsOf, manualJob } from '../job-edits';

const READ: PageJob = {
  url: 'https://www.getaleph.com/careers?ashby_jid=b5bae0ef',
  title: 'Careers | Aleph',
  company: 'Getaleph',
  location: null,
  description: 'Join us.',
  datePosted: null,
  employmentType: null,
  source: 'page',
  looksLikeJob: false,
};

describe('editsFrom', () => {
  it('keeps only what changed, trimmed', () => {
    const fields = { ...fieldsOf(READ), title: ' Engagement Associate ', company: 'Aleph' };
    expect(editsFrom(READ, fields)).toEqual({ title: 'Engagement Associate', company: 'Aleph' });
  });
  it('is null when nothing changed, and keeps the reading for a cleared title or company', () => {
    expect(editsFrom(READ, fieldsOf(READ))).toBeNull();
    expect(editsFrom(READ, { ...fieldsOf(READ), title: '   ', company: '' })).toBeNull();
  });
  it('adds a location, or clears one', () => {
    expect(editsFrom(READ, { ...fieldsOf(READ), location: 'Remote' })).toEqual({ location: 'Remote' });
    const located = { ...READ, location: 'Austin, TX' };
    expect(editsFrom(located, { ...fieldsOf(located), location: '' })).toEqual({ location: null });
  });
});

describe('editsFrom with pay and the description', () => {
  it('sends typed pay, and a description only when it changed', () => {
    const fields = { ...fieldsOf(READ), salary: '$110k – $130k', description: 'Own partner relationships.' };
    expect(editsFrom(READ, fields)).toEqual({ salary: '$110k – $130k', description: 'Own partner relationships.' });
    expect(editsFrom(READ, { ...fieldsOf(READ), description: ' Join us. ' })).toBeNull();
  });
});

describe('corrected', () => {
  it('shows the corrections and treats the page as a job', () => {
    expect(corrected(READ, { title: 'Engagement Associate', company: 'Aleph' })).toMatchObject({
      title: 'Engagement Associate',
      company: 'Aleph',
      location: null,
      looksLikeJob: true,
    });
    expect(corrected(READ, null)).toBe(READ);
  });
});

describe('manualJob', () => {
  const filled = {
    url: 'https://jobs.ashbyhq.com/aleph/b5bae0ef',
    title: 'Engagement Associate',
    company: 'Aleph',
    location: ' Remote ',
    salary: ' $110k – $130k ',
    description: '  Own client relationships.  ',
  };

  it('builds the page Save sends, with every field as an edit', () => {
    const check = manualJob(filled);
    expect(check).toMatchObject({
      ok: true,
      raw: { url: filled.url, docTitle: 'Engagement Associate', h1: 'Engagement Associate', jsonLd: [], frames: [] },
      edits: { title: 'Engagement Associate', company: 'Aleph', location: 'Remote', salary: '$110k – $130k' },
      job: { title: 'Engagement Associate', company: 'Aleph', location: 'Remote', looksLikeJob: true },
    });
    if (check.ok) expect(check.raw.mainText).toBe('Own client relationships.');
  });

  it('asks for a title, a company and a web link', () => {
    expect(manualJob({ ...filled, title: ' ' })).toEqual({ ok: false, message: 'Add the job title and the company.' });
    expect(manualJob({ ...filled, url: 'aleph careers page' })).toMatchObject({ ok: false });
    expect(manualJob({ ...filled, url: 'mailto:jobs@aleph.com' })).toMatchObject({ ok: false });
  });

  it('starts from the page address only when it is a web page', () => {
    expect(emptyManual('https://example.com/job').url).toBe('https://example.com/job');
    expect(emptyManual('chrome://newtab/').url).toBe('');
    expect(emptyManual(null).url).toBe('');
  });
});

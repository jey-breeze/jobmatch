import { describe, expect, it } from 'vitest';
import { headerWindow, locationFromHeader } from '../header-location';

// The real header of the résumé that exposed the bug: no location anywhere in
// it, yet the model returned Portland, OR on one run and Raleigh, NC on
// another — both lifted from the work history further down.
const NO_LOCATION_HEADER = `JESSE BRIGGS

jebriggs2@usfca.edu | (541) 315-0939 | LinkedIn URL



Experienced and Passionate Program Manager with a high interest in Healthcare Technology.`;

const WORK_HISTORY = `

EXPERIENCE

Program Manager, Acme Health — Portland, OR
Supply Chain Specialist, Globex — Raleigh, NC`;

describe('headerWindow', () => {
  it('skips blank lines instead of spending the budget on them', () => {
    expect(headerWindow(NO_LOCATION_HEADER)).toBe(
      [
        'JESSE BRIGGS',
        'jebriggs2@usfca.edu | (541) 315-0939 | LinkedIn URL',
        'Experienced and Passionate Program Manager with a high interest in Healthcare Technology.',
      ].join('\n'),
    );
  });

  it('stops after five non-blank lines', () => {
    const text = Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\n');
    expect(headerWindow(text).split('\n')).toHaveLength(5);
  });
});

describe('locationFromHeader', () => {
  it('drops a city the model took from the work history', () => {
    const resume = NO_LOCATION_HEADER + WORK_HISTORY;
    expect(locationFromHeader(resume, 'Portland, OR')).toBeNull();
    expect(locationFromHeader(resume, 'Raleigh, NC')).toBeNull();
  });

  it('keeps a location the header actually states', () => {
    const resume = `Jesse Briggs\nDenver, CO | jesse@example.com` + WORK_HISTORY;
    expect(locationFromHeader(resume, 'Denver, CO')).toBe('Denver, CO');
  });

  it('keeps it when the model normalized the state', () => {
    const resume = `Jesse Briggs\nPortland, Oregon | jesse@example.com`;
    expect(locationFromHeader(resume, 'Portland, OR')).toBe('Portland, OR');
  });

  it('matches case- and accent-insensitively', () => {
    expect(locationFromHeader('JESSE BRIGGS\nMONTREAL, QC', 'Montréal, QC')).toBe('Montréal, QC');
  });

  it('requires the whole string for a bare region', () => {
    expect(locationFromHeader('Jesse Briggs\nOregon', 'Oregon')).toBe('Oregon');
    expect(locationFromHeader('Jesse Briggs\nemail@example.com', 'Oregon')).toBeNull();
  });

  it('passes null through', () => {
    expect(locationFromHeader(NO_LOCATION_HEADER, null)).toBeNull();
    expect(locationFromHeader(NO_LOCATION_HEADER, '   ')).toBeNull();
  });

  it('does not credit a header that is empty', () => {
    expect(locationFromHeader('', 'Denver, CO')).toBeNull();
  });
});

describe('headerWindow section boundary', () => {
  // The five-line budget alone is not enough: with a two-line contact block
  // the first job lands inside the window and hands back the very city the
  // check is meant to reject.
  it('stops at a section heading before spending the line budget', () => {
    const resume = `Jesse Briggs
jesse@example.com
EXPERIENCE
Program Manager, Acme Health — Portland, OR
Supply Chain Specialist, Globex — Raleigh, NC`;

    expect(headerWindow(resume)).toBe('Jesse Briggs\njesse@example.com');
    expect(locationFromHeader(resume, 'Portland, OR')).toBeNull();
  });

  it('treats a decorated heading as a heading', () => {
    expect(headerWindow('Jesse Briggs\n— EXPERIENCE —\nPM, Acme — Portland, OR')).toBe(
      'Jesse Briggs',
    );
  });

  it('does not mistake summary prose for the Experience heading', () => {
    const resume = `Jesse Briggs
Denver, CO
Experienced and passionate Program Manager with an interest in Healthcare.`;
    expect(locationFromHeader(resume, 'Denver, CO')).toBe('Denver, CO');
  });
});

describe('table-style résumés', () => {
  // Found on the real résumé: a tab-laid-out education row put a university's
  // city inside the window, which would have been credited as the candidate's
  // address — the same error one row further down.
  it('treats a tab-laid-out section row as a heading', () => {
    const resume = `JESSE BRIGGS
jebriggs2@example.com | (541) 315-0939
Experienced and Passionate Program Manager with an interest in Healthcare.
Would love to join a Program Management team in the Healthcare industry.
Education\tUNIVERSITY OF SAN FRANCISCO\tSan Francisco, CA`;

    expect(headerWindow(resume)).not.toContain('San Francisco');
    expect(locationFromHeader(resume, 'San Francisco, CA')).toBeNull();
  });

  it('handles space-aligned columns too', () => {
    const resume = `Jesse Briggs\nEducation      University of San Francisco      San Francisco, CA`;
    expect(locationFromHeader(resume, 'San Francisco, CA')).toBeNull();
  });

  it('leaves a real contact line alone', () => {
    const resume = `Jesse Briggs\nDenver, CO  |  jesse@example.com  |  (555) 123-4567`;
    expect(locationFromHeader(resume, 'Denver, CO')).toBe('Denver, CO');
  });
});

describe('scanned-résumé headers', () => {
  // The OCR path has no extracted document, so the guard runs against the
  // header block the model was asked to transcribe. These are the shapes that
  // transcription comes back in.
  it('accepts a location present in a transcribed header', () => {
    const header = 'JESSE BRIGGS\nDenver, CO\njesse@example.com | (555) 123-4567';
    expect(locationFromHeader(header, 'Denver, CO')).toBe('Denver, CO');
  });

  it('rejects a location absent from the transcribed header', () => {
    const header = 'JESSE BRIGGS\njesse@example.com | (555) 123-4567';
    expect(locationFromHeader(header, 'Portland, OR')).toBeNull();
  });

  it('rejects everything when the scan had no header block', () => {
    expect(locationFromHeader('', 'Portland, OR')).toBeNull();
  });

  it('survives a header transcribed onto one line', () => {
    const header = 'Jesse Briggs · Denver, CO · jesse@example.com';
    expect(locationFromHeader(header, 'Denver, CO')).toBe('Denver, CO');
  });
});

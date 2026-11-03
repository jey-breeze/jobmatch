import { describe, expect, it } from 'vitest';
import { outputFrom, SAVED_LETTERS_SHOWN, savedLettersFrom } from '../saved-letters';

const letter = {
  header: { name: 'Jordan Alvarez', email: 'jordan@example.com', phone: '' },
  variants: [
    { style: 'concise', styleLabel: 'Concise', body: 'Dear Hiring Team, ...', wordCount: 180 },
    { style: 'standard', styleLabel: 'Standard', body: 'Dear Hiring Team, longer ...', wordCount: 310 },
  ],
  keywords_matched: ['stakeholder management'],
  keywords_missing: ['Salesforce'],
};

describe('outputFrom', () => {
  it('reads a stored generation back into letters', () => {
    expect(outputFrom(letter)).toEqual({
      header: { name: 'Jordan Alvarez', email: 'jordan@example.com' },
      variants: letter.variants,
      keywords_matched: ['stakeholder management'],
      keywords_missing: ['Salesforce'],
    });
  });

  it('skips variants it cannot show and fills small gaps', () => {
    const out = outputFrom({
      variants: [
        { style: 'bold', body: 'unknown style' },
        { style: 'standard', body: '   ' },
        { style: 'assertive', body: 'One two three' },
      ],
    });
    expect(out?.variants).toEqual([{ style: 'assertive', styleLabel: 'assertive', body: 'One two three', wordCount: 3 }]);
    expect(out?.keywords_matched).toEqual([]);
  });

  it('is null for anything that is not a set of letters', () => {
    expect(outputFrom(null)).toBeNull();
    expect(outputFrom('text')).toBeNull();
    expect(outputFrom({ variants: [] })).toBeNull();
  });
});

describe('savedLettersFrom', () => {
  const row = (id: string, content: unknown = letter) => ({ id, created_at: `2026-11-0${id}T20:00:00Z`, content });

  it('keeps the order it is given (newest first) and drops broken rows', () => {
    const out = savedLettersFrom([row('3'), row('2', { nope: true }), row('1')]);
    expect(out.map((l) => l.id)).toEqual(['3', '1']);
    expect(out[0].createdAt).toBe('2026-11-03T20:00:00Z');
  });

  it(`shows at most ${SAVED_LETTERS_SHOWN}`, () => {
    expect(savedLettersFrom([row('5'), row('4'), row('3'), row('2'), row('1')])).toHaveLength(SAVED_LETTERS_SHOWN);
  });

  it('is empty with nothing saved', () => {
    expect(savedLettersFrom(null)).toEqual([]);
  });
});

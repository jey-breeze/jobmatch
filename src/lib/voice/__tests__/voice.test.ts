import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isVoiceEnabled } from '../index';
import { splitForSpeech, MAX_TTS_CHARS } from '../providers/deepgram-aura';

describe('isVoiceEnabled', () => {
  let saved: { groq: string | undefined; deepgram: string | undefined };

  beforeEach(() => {
    saved = { groq: process.env.GROQ_API_KEY, deepgram: process.env.DEEPGRAM_API_KEY };
  });
  afterEach(() => {
    if (saved.groq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = saved.groq;
    if (saved.deepgram === undefined) delete process.env.DEEPGRAM_API_KEY;
    else process.env.DEEPGRAM_API_KEY = saved.deepgram;
  });

  it('is true only when both keys are present and non-empty', () => {
    process.env.GROQ_API_KEY = 'g';
    process.env.DEEPGRAM_API_KEY = 'd';
    expect(isVoiceEnabled()).toBe(true);
  });

  it('is false when either key is missing', () => {
    delete process.env.GROQ_API_KEY;
    process.env.DEEPGRAM_API_KEY = 'd';
    expect(isVoiceEnabled()).toBe(false);

    process.env.GROQ_API_KEY = 'g';
    delete process.env.DEEPGRAM_API_KEY;
    expect(isVoiceEnabled()).toBe(false);
  });

  it('is false when a key is blank or whitespace', () => {
    process.env.GROQ_API_KEY = '   ';
    process.env.DEEPGRAM_API_KEY = 'd';
    expect(isVoiceEnabled()).toBe(false);
  });
});

describe('splitForSpeech', () => {
  it('returns [] for empty or whitespace input', () => {
    expect(splitForSpeech('')).toEqual([]);
    expect(splitForSpeech('   \n  ')).toEqual([]);
  });

  it('returns a single chunk when text fits under the cap', () => {
    expect(splitForSpeech('Tell me about a time you led a team.')).toEqual([
      'Tell me about a time you led a team.',
    ]);
  });

  it('collapses internal whitespace', () => {
    expect(splitForSpeech('Hello   world\n\nagain')).toEqual(['Hello world again']);
  });

  it('splits on sentence boundaries and keeps every chunk within the cap', () => {
    const sentence = 'This is a fairly long interviewer sentence that carries some weight. ';
    const text = sentence.repeat(20); // ~1360 chars, well over the cap
    const chunks = splitForSpeech(text, 200);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(200);
    // No sentence terminator is orphaned mid-chunk at the join: rejoining and
    // stripping spaces reproduces the source content.
    expect(chunks.join(' ').replace(/\s+/g, ' ').trim()).toBe(text.replace(/\s+/g, ' ').trim());
  });

  it('breaks a single over-long sentence on word boundaries', () => {
    const long = `${'word '.repeat(80).trim()}.`; // one 400-ish char sentence, no interior terminator
    const chunks = splitForSpeech(long, 100);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.length).toBeLessThanOrEqual(100);
      expect(c.startsWith(' ')).toBe(false);
      expect(c.endsWith(' ')).toBe(false);
    }
  });

  it('chops a single word longer than the cap by characters', () => {
    const chunks = splitForSpeech('x'.repeat(250), 100);
    expect(chunks).toEqual(['x'.repeat(100), 'x'.repeat(100), 'x'.repeat(50)]);
  });

  it('defaults the cap to MAX_TTS_CHARS', () => {
    const text = 'A short sentence. '.repeat(60); // ~1080 chars
    const chunks = splitForSpeech(text);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(MAX_TTS_CHARS);
  });
});

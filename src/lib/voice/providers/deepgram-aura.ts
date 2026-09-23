import 'server-only';

import type { TtsProvider } from '../index';

/**
 * Text to speech via Deepgram Aura-2. The interviewer's line goes out as MP3
 * the browser can play from a blob URL.
 *
 * Deepgram allows up to 2000 characters per request, but we cap each call far
 * lower and split longer lines on sentence boundaries: shorter requests come
 * back faster, so the first audio starts playing sooner, and a mid-sentence cut
 * never lands on a word. The per-call buffers are concatenated — MP3 is a stream
 * of self-contained frames, so joined chunks play back as one clip.
 */
const ENDPOINT = 'https://api.deepgram.com/v1/speak';

/** The voice, in one place so it can change without touching the request code. */
export const AURA_VOICE = 'aura-2-thalia-en';

/** The mime Aura returns and we ask for. */
const AURA_MIME = 'audio/mpeg';

/** Max characters per synthesize call. Well under Deepgram's 2000 hard limit. */
export const MAX_TTS_CHARS = 600;

/**
 * Split `text` into chunks no longer than `max`, breaking on sentence
 * boundaries. A sentence longer than `max` on its own is hard-split on word
 * boundaries (and, for a single word longer than `max`, on characters), so no
 * chunk ever exceeds the cap. Whitespace is collapsed. Returns [] for empty
 * input.
 */
export function splitForSpeech(text: string, max: number = MAX_TTS_CHARS): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= max) return [clean];

  // Sentence-ish units: text up to and including a run of . ! ? terminators, or
  // the trailing fragment when it has none.
  const units = clean.match(/[^.!?]*[.!?]+|[^.!?]+$/g) ?? [clean];

  const chunks: string[] = [];
  let current = '';
  const flush = () => {
    if (current) {
      chunks.push(current);
      current = '';
    }
  };

  for (const raw of units) {
    const unit = raw.trim();
    if (!unit) continue;

    if (unit.length > max) {
      flush();
      for (const piece of hardSplit(unit, max)) chunks.push(piece);
      continue;
    }

    if (!current) current = unit;
    else if (current.length + 1 + unit.length <= max) current = `${current} ${unit}`;
    else {
      flush();
      current = unit;
    }
  }
  flush();
  return chunks;
}

/** Split an over-long unit on word boundaries, then characters as a last resort. */
function hardSplit(unit: string, max: number): string[] {
  const out: string[] = [];
  let current = '';
  for (const word of unit.split(' ')) {
    if (word.length > max) {
      if (current) {
        out.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += max) out.push(word.slice(i, i + max));
      continue;
    }
    if (!current) current = word;
    else if (current.length + 1 + word.length <= max) current = `${current} ${word}`;
    else {
      out.push(current);
      current = word;
    }
  }
  if (current) out.push(current);
  return out;
}

export const deepgramAura: TtsProvider = {
  async synthesize(text) {
    const key = process.env.DEEPGRAM_API_KEY;
    if (!key) return null;

    const chunks = splitForSpeech(text);
    if (chunks.length === 0) return null;

    try {
      const buffers: Buffer[] = [];
      for (const chunk of chunks) {
        const res = await fetch(`${ENDPOINT}?model=${AURA_VOICE}`, {
          method: 'POST',
          headers: {
            Authorization: `Token ${key}`,
            'Content-Type': 'application/json',
            Accept: AURA_MIME,
          },
          body: JSON.stringify({ text: chunk }),
        });

        if (!res.ok) {
          console.error(`[voice:deepgram-aura] HTTP ${res.status}`, (await res.text()).slice(0, 300));
          return null;
        }

        buffers.push(Buffer.from(await res.arrayBuffer()));
      }

      const audio = Buffer.concat(buffers);
      if (audio.length === 0) return null;
      return { audio, mime: AURA_MIME };
    } catch (error) {
      console.error('[voice:deepgram-aura] call failed', error);
      return null;
    }
  },
};

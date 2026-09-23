import 'server-only';

import type { SttProvider } from '../index';

/**
 * Speech to text via Groq's OpenAI-compatible Whisper endpoint.
 *
 * whisper-large-v3-turbo is fast enough to keep a turn feeling live: a 20 second
 * clip transcribes in well under two seconds. We ask for verbose_json so the
 * response carries the clip duration alongside the transcript, and pin the
 * language to English so the model does not waste effort detecting it.
 */
const ENDPOINT = 'https://api.groq.com/openai/v1/audio/transcriptions';
const MODEL = 'whisper-large-v3-turbo';

/** Groq detects the format from the file extension, so give the blob a real name. */
function fileNameFor(mime: string): string {
  const ext = mime.includes('webm')
    ? 'webm'
    : mime.includes('ogg')
      ? 'ogg'
      : mime.includes('mp4') || mime.includes('m4a')
        ? 'mp4'
        : mime.includes('mpeg') || mime.includes('mp3')
          ? 'mp3'
          : mime.includes('wav')
            ? 'wav'
            : 'webm';
  return `answer.${ext}`;
}

export const groqWhisper: SttProvider = {
  async transcribe(audio, mime) {
    const key = process.env.GROQ_API_KEY;
    if (!key) return null;

    try {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(audio)], { type: mime }), fileNameFor(mime));
      form.append('model', MODEL);
      form.append('response_format', 'verbose_json');
      form.append('language', 'en');

      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}` },
        body: form,
      });

      if (!res.ok) {
        console.error(`[voice:groq-whisper] HTTP ${res.status}`, (await res.text()).slice(0, 300));
        return null;
      }

      const json: unknown = await res.json();
      const data = json as { text?: unknown; duration?: unknown };
      if (typeof data.text !== 'string') {
        console.error('[voice:groq-whisper] response missing text field', data);
        return null;
      }
      // Whisper reports duration in seconds; the interface wants milliseconds.
      const durationMs = typeof data.duration === 'number' ? Math.round(data.duration * 1000) : null;
      return { text: data.text.trim(), durationMs };
    } catch (error) {
      console.error('[voice:groq-whisper] call failed', error);
      return null;
    }
  },
};

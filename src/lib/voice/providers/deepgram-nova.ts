import 'server-only';

import type { SttProvider } from '../index';

/**
 * Alternate speech to text via Deepgram Nova-3. Implemented so the STT seam has
 * a second option, but NOT wired by default — VOICE_PROVIDERS.stt is Groq
 * Whisper. Swapping to this is one line there.
 *
 * Unlike Groq's multipart upload, Deepgram takes the raw audio bytes as the
 * request body with Content-Type set to the recorded mime.
 */
const ENDPOINT = 'https://api.deepgram.com/v1/listen?model=nova-3';

export const deepgramNova: SttProvider = {
  async transcribe(audio, mime) {
    const key = process.env.DEEPGRAM_API_KEY;
    if (!key) return null;

    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { Authorization: `Token ${key}`, 'Content-Type': mime },
        body: new Uint8Array(audio),
      });

      if (!res.ok) {
        console.error(`[voice:deepgram-nova] HTTP ${res.status}`, (await res.text()).slice(0, 300));
        return null;
      }

      const json: unknown = await res.json();
      const data = json as {
        results?: { channels?: { alternatives?: { transcript?: unknown }[] }[] };
        metadata?: { duration?: unknown };
      };
      const transcript = data.results?.channels?.[0]?.alternatives?.[0]?.transcript;
      if (typeof transcript !== 'string') {
        console.error('[voice:deepgram-nova] response missing transcript', data);
        return null;
      }
      // Deepgram reports duration in seconds; the interface wants milliseconds.
      const duration = data.metadata?.duration;
      const durationMs = typeof duration === 'number' ? Math.round(duration * 1000) : null;
      return { text: transcript.trim(), durationMs };
    } catch (error) {
      console.error('[voice:deepgram-nova] call failed', error);
      return null;
    }
  },
};

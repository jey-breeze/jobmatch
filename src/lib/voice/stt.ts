import 'server-only';

import { isVoiceEnabled, VOICE_PROVIDERS, type SttProvider, type SttProviderName } from './index';
import { groqWhisper } from './providers/groq-whisper';
import { deepgramNova } from './providers/deepgram-nova';

/** The one place that maps a provider name to its implementation. */
const REGISTRY: Record<SttProviderName, SttProvider> = {
  'groq-whisper': groqWhisper,
  'deepgram-nova': deepgramNova,
};

/**
 * Transcribe recorded audio with the active STT provider. Returns null when
 * voice is disabled or the provider fails, so the caller degrades to text.
 */
export async function transcribe(
  audio: Buffer,
  mime: string,
): Promise<{ text: string; durationMs: number | null } | null> {
  if (!isVoiceEnabled()) return null;
  return REGISTRY[VOICE_PROVIDERS.stt].transcribe(audio, mime);
}

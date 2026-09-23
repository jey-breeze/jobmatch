import 'server-only';

import { isVoiceEnabled, VOICE_PROVIDERS, type TtsProvider, type TtsProviderName } from './index';
import { deepgramAura } from './providers/deepgram-aura';

/** The one place that maps a provider name to its implementation. */
const REGISTRY: Record<TtsProviderName, TtsProvider> = {
  'deepgram-aura': deepgramAura,
};

/**
 * Synthesize the interviewer's line with the active TTS provider. Returns null
 * when voice is disabled or the provider fails, so the caller falls back to
 * showing the line as text.
 */
export async function synthesize(text: string): Promise<{ audio: Buffer; mime: string } | null> {
  if (!isVoiceEnabled()) return null;
  return REGISTRY[VOICE_PROVIDERS.tts].synthesize(text);
}

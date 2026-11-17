// Build-time guard — the voice provider keys must never be reachable from a
// Client Component. Same note as src/lib/llm.ts and src/lib/supabase/service.ts.
import 'server-only';

/**
 * Voice providers, behind interfaces, with the same guard-and-degrade contract
 * as the LLM: the keys may be absent, every call returns null rather than
 * throwing, and a swap is one line.
 *
 * Two seams — speech to text (the candidate's answer) and text to speech (the
 * interviewer's line). Each provider is a small module implementing one of the
 * interfaces below; `stt.ts` and `tts.ts` pick the active one from
 * `VOICE_PROVIDERS`. Nothing here talks to an external origin except the
 * provider's own API, and the whole feature is gated by `isVoiceEnabled()`.
 */

/** Speech to text: transcribe recorded audio into the candidate's words. */
export interface SttProvider {
  /**
   * Transcribe `audio` of the given `mime` (e.g. "audio/webm"). Returns the
   * text and, when the provider reports it, the clip duration in milliseconds.
   * Returns null when the call fails; an empty-but-successful transcript comes
   * back as `{ text: '', ... }`, not null.
   */
  transcribe(audio: Buffer, mime: string): Promise<{ text: string; durationMs: number | null } | null>;
}

/** Text to speech: synthesize the interviewer's line into playable audio. */
export interface TtsProvider {
  /** Synthesize `text` to audio bytes plus their mime. Returns null on failure. */
  synthesize(text: string): Promise<{ audio: Buffer; mime: string } | null>;
}

/**
 * Voice is on only when both keys are present: STT (Groq) and TTS (Deepgram)
 * are separate accounts, and half a pipeline is no pipeline. Missing either one
 * degrades the coach to text, exactly as a missing ANTHROPIC_API_KEY degrades
 * scoring to the deterministic path.
 */
export function isVoiceEnabled(): boolean {
  return Boolean(process.env.GROQ_API_KEY?.trim()) && Boolean(process.env.DEEPGRAM_API_KEY?.trim());
}

export const STT_PROVIDER_NAMES = ['groq-whisper', 'deepgram-nova'] as const;
export const TTS_PROVIDER_NAMES = ['deepgram-aura'] as const;
export type SttProviderName = (typeof STT_PROVIDER_NAMES)[number];
export type TtsProviderName = (typeof TTS_PROVIDER_NAMES)[number];

/**
 * The active provider for each seam, read once. Changing STT from Groq Whisper
 * to Deepgram Nova (already implemented, just not wired) is this one line.
 */
/**
 * The privacy policy names Groq as the only service that hears a candidate's
 * voice, and Deepgram as reading questions aloud only. Switching `stt` to
 * 'deepgram-nova' (or any new provider) changes who receives recordings:
 * update the policy and announce it with PRIVACY_NOTICE first (CLAUDE.md).
 */
export const VOICE_PROVIDERS: { stt: SttProviderName; tts: TtsProviderName } = {
  stt: 'groq-whisper',
  tts: 'deepgram-aura',
};

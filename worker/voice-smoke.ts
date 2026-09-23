/**
 * TEMPORARY verification aid for Step 13, safe to delete once voice is proven.
 *
 * Round-trips the voice providers end to end so you can confirm the plumbing
 * with real keys: it transcribes an audio clip and synthesizes a line to MP3.
 *
 *   npm run voice-smoke                       # self-generates its input via TTS
 *   npm run voice-smoke -- path/to/clip.webm  # transcribes your own clip
 *
 * With a real recorded clip you can check the acceptance timing directly
 * (a 20 second webm/opus clip should transcribe in under two seconds). With no
 * argument it synthesizes a sample line and feeds that MP3 back through STT, so
 * it needs no committed audio fixture.
 *
 * It needs GROQ_API_KEY and DEEPGRAM_API_KEY (read from .env.local locally). It
 * imports the server-only voice modules, so it runs through Node with the
 * `react-server` condition, exactly like the coach eval.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isVoiceEnabled } from '@/lib/voice';
import { transcribe } from '@/lib/voice/stt';
import { synthesize } from '@/lib/voice/tts';
import { loadLocalEnv } from './env';

const SAMPLE_LINE =
  'Tell me about a time you disagreed with a teammate and what you personally did to resolve it.';
const FORTY_WORD_LINE =
  'Thanks for that. I want to dig into one specific moment rather than your general approach, so walk ' +
  'me through a single time this actually happened: what the situation was, what you personally decided ' +
  'to do about it, and how it turned out in the end.';

function mimeFor(path: string): string {
  if (path.endsWith('.webm')) return 'audio/webm';
  if (path.endsWith('.ogg')) return 'audio/ogg';
  if (path.endsWith('.mp4') || path.endsWith('.m4a')) return 'audio/mp4';
  if (path.endsWith('.wav')) return 'audio/wav';
  return 'audio/mpeg';
}

async function main(argv: string[]): Promise<void> {
  loadLocalEnv();

  if (!isVoiceEnabled()) {
    console.log(
      '[voice-smoke] voice is disabled (GROQ_API_KEY and DEEPGRAM_API_KEY not both set). ' +
        'Nothing was called and nothing threw — this is the correct degraded state.',
    );
    return;
  }

  // ---- obtain an input clip ----
  const clipArg = argv[0];
  let audio: Buffer;
  let mime: string;
  if (clipArg) {
    if (!existsSync(clipArg)) {
      console.error(`[voice-smoke] no such file: ${clipArg}`);
      process.exitCode = 1;
      return;
    }
    audio = readFileSync(clipArg);
    mime = mimeFor(clipArg);
    console.log(`[voice-smoke] using clip ${clipArg} (${mime}, ${audio.length} bytes)`);
  } else {
    console.log('[voice-smoke] no clip given — synthesizing one via TTS to feed back through STT');
    const seed = await synthesize(SAMPLE_LINE);
    if (!seed) {
      console.error('[voice-smoke] TTS returned null while generating the seed clip');
      process.exitCode = 1;
      return;
    }
    audio = seed.audio;
    mime = seed.mime;
    console.log(`[voice-smoke] seed clip ${audio.length} bytes (${mime})`);
  }

  // ---- STT ----
  const t0 = performance.now();
  const stt = await transcribe(audio, mime);
  const sttMs = Math.round(performance.now() - t0);
  if (!stt) {
    console.error('[voice-smoke] STT returned null');
    process.exitCode = 1;
    return;
  }
  console.log(`[voice-smoke] STT ${sttMs}ms  clip=${stt.durationMs ?? '?'}ms  text="${stt.text}"`);

  // ---- TTS ----
  const t1 = performance.now();
  const tts = await synthesize(FORTY_WORD_LINE);
  const ttsMs = Math.round(performance.now() - t1);
  if (!tts) {
    console.error('[voice-smoke] TTS returned null');
    process.exitCode = 1;
    return;
  }
  const outPath = join(tmpdir(), 'voice-smoke-out.mp3');
  writeFileSync(outPath, tts.audio);
  console.log(`[voice-smoke] TTS ${ttsMs}ms  ${tts.audio.length} bytes (${tts.mime}) -> ${outPath}`);
  console.log('[voice-smoke] done — play the MP3 above to confirm it is audible.');
}

main(process.argv.slice(2)).catch((err) => {
  console.error('[voice-smoke] failed:', err);
  process.exitCode = 1;
});

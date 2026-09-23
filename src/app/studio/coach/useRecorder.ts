'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * The mic side of the voice loop: tap to start, tap to stop, get a blob back.
 * No barge-in and no voice-activity detection in v1 — the user drives both
 * edges. A 120 second hard stop protects the upload size cap, with a visible
 * countdown from 90 seconds in, and a live level meter proves the mic is open.
 *
 * Everything is torn down on stop and on unmount: the mic track is stopped (so
 * the browser's recording indicator goes off between turns) and the audio
 * context is closed.
 */
export type RecorderState = 'idle' | 'recording' | 'stopped';
export type RecorderError = 'mic_denied' | 'unsupported' | 'failed';

/** Hard cap on a single answer, matched to the action's size limit. */
const HARD_STOP_MS = 120_000;
/** Start showing the countdown when this many seconds remain. */
const COUNTDOWN_FROM_S = 90;
/** Meter / countdown sample interval. ~12fps is smooth enough for a bar. */
const TICK_MS = 80;

export interface RecorderOptions {
  /** Called once a recording stops and its clip is ready — the submit trigger. */
  onClip?: (blob: Blob, mimeType: string, durationMs: number) => void;
  /** Called when recording could not start (denied, unsupported, or failed). */
  onError?: (error: RecorderError) => void;
}

export interface Recorder {
  state: RecorderState;
  /** Latest recorded clip, once state is 'stopped'. */
  blob: Blob | null;
  /** The clip's mime, e.g. "audio/webm;codecs=opus". */
  mimeType: string;
  /** Measured clip length; the server records STT's duration as the truth. */
  durationMs: number | null;
  error: RecorderError | null;
  /** 0..1 input level for the meter, live while recording. */
  level: number;
  /** Seconds until the hard stop, only once at or under the countdown window. */
  secondsLeft: number | null;
  start: () => void;
  stop: () => void;
  /** Return to idle for the next answer, clearing the last clip. */
  reset: () => void;
}

/** The container mime to record in, first that this browser supports. */
function pickMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  // Chrome/Firefox produce webm/opus; Safari only does mp4.
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

export function useRecorder(options: RecorderOptions = {}): Recorder {
  // Kept in a ref so a fresh callback each render never re-subscribes anything.
  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });

  const [state, setState] = useState<RecorderState>('idle');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [mimeType, setMimeType] = useState('');
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [error, setError] = useState<RecorderError | null>(null);
  const [level, setLevel] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const teardown = useCallback(() => {
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    analyserRef.current = null;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  }, []);

  // Stop everything if the component unmounts mid-recording.
  useEffect(() => () => teardown(), [teardown]);

  const stop = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') rec.stop();
  }, []);

  const start = useCallback(async () => {
    setError(null);
    setBlob(null);
    setDurationMs(null);
    setSecondsLeft(null);
    setLevel(0);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices || typeof MediaRecorder === 'undefined') {
      setError('unsupported');
      optionsRef.current.onError?.('unsupported');
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      // Denied, dismissed, or no device — all land here as a denial.
      setError('mic_denied');
      optionsRef.current.onError?.('mic_denied');
      return;
    }
    streamRef.current = stream;

    // Level meter off an AnalyserNode. Best-effort: a failure here must not stop
    // the recording, only the meter.
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        const ctx = new Ctx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        analyserRef.current = analyser;
      }
    } catch {
      analyserRef.current = null;
    }

    const preferred = pickMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream);
    } catch {
      setError('failed');
      teardown();
      optionsRef.current.onError?.('failed');
      return;
    }
    recorderRef.current = recorder;
    const type = recorder.mimeType || preferred || 'audio/webm';
    setMimeType(type);
    chunksRef.current = [];

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      const clip = new Blob(chunksRef.current, { type });
      const dur = Math.round(performance.now() - startedAtRef.current);
      setBlob(clip);
      setDurationMs(dur);
      setState('stopped');
      setLevel(0);
      setSecondsLeft(null);
      teardown();
      optionsRef.current.onClip?.(clip, type, dur);
    };

    startedAtRef.current = performance.now();
    recorder.start();
    setState('recording');

    const buffer = analyserRef.current ? new Uint8Array(analyserRef.current.frequencyBinCount) : null;
    tickRef.current = setInterval(() => {
      // Meter
      const analyser = analyserRef.current;
      if (analyser && buffer) {
        analyser.getByteTimeDomainData(buffer);
        let peak = 0;
        for (const v of buffer) {
          const d = Math.abs(v - 128) / 128;
          if (d > peak) peak = d;
        }
        setLevel(peak);
      }
      // Countdown + hard stop
      const remaining = HARD_STOP_MS - (performance.now() - startedAtRef.current);
      if (remaining <= 0) {
        stop();
        return;
      }
      const secs = Math.ceil(remaining / 1000);
      setSecondsLeft(secs <= COUNTDOWN_FROM_S ? secs : null);
    }, TICK_MS);
  }, [stop, teardown]);

  const reset = useCallback(() => {
    setState('idle');
    setBlob(null);
    setDurationMs(null);
    setError(null);
    setSecondsLeft(null);
    setLevel(0);
  }, []);

  return { state, blob, mimeType, durationMs, error, level, secondsLeft, start, stop, reset };
}

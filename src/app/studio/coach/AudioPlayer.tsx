'use client';

import { useEffect, useRef, useState } from 'react';

/** Decode base64 audio (the interviewer's MP3) into an object URL. */
function base64ToBlobUrl(base64: string, mime = 'audio/mpeg'): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

/**
 * Plays the interviewer's synthesized line. Fed either base64 (from the server)
 * or an existing object URL (the user's own answer, for replay). When we build
 * an object URL from base64 we revoke it when the source changes or the player
 * unmounts — not on end, so a replay still works.
 *
 * Autoplay only ever runs after the user has interacted with the page (the Start
 * click). If the browser still blocks it — Safari can — we surface a Play
 * button rather than failing silently. The <audio> src is set on the element in
 * an effect rather than held in state, so nothing here re-renders to load.
 */
export function AudioPlayer({
  base64,
  src,
  autoPlay = false,
  onEnded,
  onStarted,
  label = 'Replay',
}: {
  base64?: string | null;
  src?: string | null;
  autoPlay?: boolean;
  onEnded?: () => void;
  /** Fired when playback actually begins — used to time the perceived wait. */
  onStarted?: () => void;
  label?: string;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [needsTap, setNeedsTap] = useState(false);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;

    let objectUrl: string | null = null;
    let url = src ?? null;
    if (!url && base64) {
      objectUrl = base64ToBlobUrl(base64);
      url = objectUrl;
    }
    if (!url) return;

    el.src = url;
    if (autoPlay) {
      el.play().then(
        () => setNeedsTap(false),
        () => setNeedsTap(true),
      );
    }
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [base64, src, autoPlay]);

  if (!src && !base64) return null;

  return (
    <span className="inline-flex items-center gap-2">
      <audio
        ref={audioRef}
        onEnded={onEnded}
        onPlay={() => {
          setNeedsTap(false);
          onStarted?.();
        }}
      />
      <button
        type="button"
        onClick={() => void audioRef.current?.play().catch(() => setNeedsTap(true))}
        className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface px-2.5 py-1 text-[12px] font-semibold text-foreground transition hover:bg-background focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        <span aria-hidden="true">▸</span>
        {needsTap ? 'Play question' : label}
      </button>
    </span>
  );
}

import Link from 'next/link';
import { WeaveMark } from '@/components/WeaveMark';
import { Wordmark } from '@/components/Wordmark';

/**
 * The centered column every auth screen sits in: logo above a 400px white card
 * on the desk background, with a swap link below. Server component — the card's
 * interactivity lives in its own client child.
 */
export function AuthShell({
  children,
  swap,
}: {
  children: React.ReactNode;
  swap: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10">
      <Link href="/" className="mb-4 flex items-center gap-2">
        <WeaveMark size={23} />
        <Wordmark className="text-[25px]" />
      </Link>
      <div className="w-full max-w-[400px] rounded-2xl border border-border bg-surface p-[26px_28px] px-7 py-[26px] shadow-[0_10px_30px_rgba(60,40,20,.12)]">
        {children}
      </div>
      <p className="mt-4 text-[13px] text-muted">{swap}</p>
      <Link href="/privacy" className="mt-2 text-[12px] text-muted hover:text-foreground hover:underline">
        Privacy
      </Link>
    </div>
  );
}

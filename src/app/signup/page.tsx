import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { AuthShell } from '../auth/AuthShell';
import { SignupForm } from './SignupForm';
import { sanitizeNext } from '../auth/resolve-redirect';

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) redirect('/home');

  const params = await searchParams;
  const next = sanitizeNext(params.next) ?? undefined;

  return (
    <AuthShell
      swap={
        <>
          Already have an account?{' '}
          <Link href="/login" className="font-semibold text-accent-dark hover:underline">
            Log in
          </Link>
        </>
      }
    >
      <SignupForm next={next} />
      <p className="mt-4 text-center text-[12.5px] text-muted">
        Free while in beta. Your resume stays yours.
      </p>
    </AuthShell>
  );
}

import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { AuthShell } from '../auth/AuthShell';
import { LoginForm } from './LoginForm';
import { sanitizeNext } from '../auth/resolve-redirect';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; deleted?: string }>;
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
          New here?{' '}
          <Link href="/signup" className="font-semibold text-accent-dark hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      {params.deleted ? (
        <div className="mb-4">
          <Alert tone="success">Your account and everything in it were deleted.</Alert>
        </div>
      ) : null}
      <LoginForm next={next} initialError={params.error ?? undefined} />
    </AuthShell>
  );
}

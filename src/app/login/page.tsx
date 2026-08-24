import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { AuthShell } from '../auth/AuthShell';
import { LoginForm } from './LoginForm';
import { sanitizeNext } from '../auth/resolve-redirect';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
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
      <LoginForm next={next} initialError={params.error ?? undefined} />
    </AuthShell>
  );
}

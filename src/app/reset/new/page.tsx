import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { AuthShell } from '../../auth/AuthShell';
import { SetNewPasswordForm } from '../SetNewPasswordForm';

/**
 * The second half of a reset. The email link routed through /auth/callback,
 * which created a session, so a real visitor arrives signed in. Anyone here
 * without a session followed a stale or forged link — send them to request a
 * fresh one rather than showing a form that can't work.
 */
export default async function SetNewPasswordPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/reset');

  return (
    <AuthShell
      swap={
        <>
          Didn&rsquo;t mean to?{' '}
          <Link href="/home" className="font-semibold text-accent-dark hover:underline">
            Back to your feed
          </Link>
        </>
      }
    >
      <SetNewPasswordForm />
    </AuthShell>
  );
}

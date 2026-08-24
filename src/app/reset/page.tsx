import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { AuthShell } from '../auth/AuthShell';
import { ResetRequestForm } from './ResetRequestForm';

export default async function ResetPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (user) redirect('/home');

  return (
    <AuthShell
      swap={
        <>
          Remembered it?{' '}
          <Link href="/login" className="font-semibold text-accent-dark hover:underline">
            Log in
          </Link>
        </>
      }
    >
      <ResetRequestForm />
    </AuthShell>
  );
}

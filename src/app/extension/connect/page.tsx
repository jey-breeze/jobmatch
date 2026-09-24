import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { allowedExtensionIds } from '@/lib/ext/extension-ids';
import { AuthShell } from '../../auth/AuthShell';
import { ConnectClient } from './ConnectClient';

/**
 * One-click connect for the browser extension. The extension's popup opens
 * this page; the signed-in user confirms, and the page creates a token and
 * hands it straight to the extension, so nothing is copied or pasted.
 *
 * The page only ever messages extension IDs on the server's allowlist. The
 * `ext` query parameter just says which allowlisted ID to try first.
 */
export default async function ExtensionConnectPage({
  searchParams,
}: {
  searchParams: Promise<{ ext?: string }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login?next=/extension/connect');

  const { ext } = await searchParams;
  const allowed = allowedExtensionIds();
  const preferred = ext && allowed.includes(ext) ? ext : null;

  return (
    <AuthShell
      swap={
        <Link href="/settings/extension" className="font-semibold text-accent-dark hover:underline">
          Manage connected browsers
        </Link>
      }
    >
      <ConnectClient extensionIds={allowed} preferredId={preferred} email={user.email ?? null} />
    </AuthShell>
  );
}

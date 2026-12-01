import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { allowedExtensionIds } from '@/lib/ext/extension-ids';
import { isAllowedRedirect } from '@/lib/ext/firefox-redirect';
import { AuthShell } from '../../auth/AuthShell';
import { ConnectClient } from './ConnectClient';

/**
 * One-click connect for the browser extension. The extension's popup opens
 * this page; the signed-in user confirms, and the page creates a token and
 * hands it straight to the extension, so nothing is copied or pasted.
 *
 * The page only ever messages extension IDs on the server's allowlist. The
 * `ext` query parameter just says which allowlisted ID to try first.
 *
 * Firefox opens it in its sign-in window with `redirect_uri`, the add-on's own
 * redirect address; the token goes there instead of in a message, and only an
 * address on the server's allowlist is accepted (firefox-redirect.ts).
 */
export default async function ExtensionConnectPage({
  searchParams,
}: {
  searchParams: Promise<{ ext?: string; redirect_uri?: string }>;
}) {
  const { ext, redirect_uri: redirectUri } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    // Back here after signing in, with the Firefox address kept.
    const back = redirectUri ? `/extension/connect?redirect_uri=${encodeURIComponent(redirectUri)}` : '/extension/connect';
    redirect(`/login?next=${encodeURIComponent(back)}`);
  }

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
      {redirectUri && !isAllowedRedirect(redirectUri) ? (
        <div className="space-y-3">
          <h1 className="text-lg font-semibold">This link isn&rsquo;t from Weavio</h1>
          <p className="text-sm text-muted">
            It asked to connect a browser extension that isn&rsquo;t Weavio&rsquo;s, so nothing was connected. To
            connect Weavio, click its icon in your toolbar and choose Connect with Weavio.
          </p>
        </div>
      ) : (
        <ConnectClient
          extensionIds={allowed}
          preferredId={preferred}
          email={user.email ?? null}
          redirectTo={redirectUri ?? null}
        />
      )}
    </AuthShell>
  );
}

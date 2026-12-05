import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Alert } from '@/components/ui';
import { createClient } from '@/lib/supabase/server';
import { TrackView } from '@/lib/analytics/TrackView';
import { chromeWebStoreUrl, edgeAddonsUrl, firefoxAddonsUrl } from '@/lib/legal';
import { ExtensionTokens, type TokenRow } from './ExtensionTokens';
import { InstallExtension } from './InstallExtension';

export default async function ExtensionSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  // token_hash is deliberately not selected: the list never needs it.
  const { data, error } = await supabase
    .from('extension_tokens')
    .select('id, label, created_at, last_used_at, revoked_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    return <Alert tone="error">Couldn’t load your connected browsers: {error.message}</Alert>;
  }

  const tokens: TokenRow[] = (data ?? []).map((t) => ({
    id: t.id,
    label: t.label,
    createdAt: t.created_at,
    lastUsedAt: t.last_used_at,
    revokedAt: t.revoked_at,
  }));

  return (
    <div className="space-y-3.5">
      <TrackView event="settings_viewed" props={{ tab: 'extension' }} />
      <p className="m-0 px-[3px] text-[12.5px] text-muted">
        The Weavio extension saves jobs to your account from any job site. Disconnect a browser any
        time and it stops right away.{' '}
        <Link href="/extension" className="font-semibold text-accent-dark underline-offset-2 hover:underline">
          See what it does
        </Link>
      </p>
      <InstallExtension stores={{ chrome: chromeWebStoreUrl(), edge: edgeAddonsUrl(), firefox: firefoxAddonsUrl() }} />
      <ExtensionTokens tokens={tokens} />
    </div>
  );
}

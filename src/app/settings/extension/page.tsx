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
    return <Alert tone="error">Failed to load your extension tokens: {error.message}</Alert>;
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
        Connect the Weavio browser extension to your account. Each token lets one browser save jobs
        to Weavio as you. Revoke a token any time and that browser disconnects immediately.
      </p>
      <InstallExtension stores={{ chrome: chromeWebStoreUrl(), edge: edgeAddonsUrl(), firefox: firefoxAddonsUrl() }} />
      <ExtensionTokens tokens={tokens} />
    </div>
  );
}

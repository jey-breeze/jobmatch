import { AppShell } from '@/components/AppShell';
import { createClient } from '@/lib/supabase/server';
import { chromeWebStoreUrl, edgeAddonsUrl, firefoxAddonsUrl } from '@/lib/legal';
import { ExtensionOverview } from './ExtensionOverview';

export const metadata = { title: 'Browser extension · Weavio' };

/**
 * The browser extension, explained, with an install button for the browser
 * the page is open in. Linked from Home's extension banner and toolkit, and
 * from Settings → Extension; deliberately not a sidebar tab, since installing
 * is a one-time job. Until a
 * store listing exists (CHROME_WEB_STORE_URL and friends), the button says
 * it's coming soon.
 */
export default async function ExtensionPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // How many browsers are connected, so someone who has it already sees that
  // first. AppShell redirects a signed-out visitor before this renders.
  const { count, error } = user
    ? await supabase
        .from('extension_tokens')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', user.id)
        .is('revoked_at', null)
    : { count: 0, error: null };

  return (
    <AppShell active="extension">
      <ExtensionOverview
        stores={{ chrome: chromeWebStoreUrl(), edge: edgeAddonsUrl(), firefox: firefoxAddonsUrl() }}
        connected={count ?? 0}
        error={error ? error.message : null}
      />
    </AppShell>
  );
}

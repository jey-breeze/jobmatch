/**
 * `npm run grant-plan -- <email> <beta|pro|lifetime> [note]`
 *
 * Gives an account a plan (extension build plan, Step 2.1). There is no billing
 * yet, so a plan is an admin grant: this writes `user_plans` with the service
 * role, the only role that can. `beta` removes the row, which is the same as
 * never having had one. Prints the account's plan before and after.
 *
 * Reads SUPABASE_SERVICE_ROLE_KEY and the Supabase URL from the environment or
 * .env.local (worker/env.ts).
 */

import { isPlan } from '@/lib/entitlements/limits';
import { getWorkerClient } from './env';

async function main(): Promise<void> {
  const [email, plan, ...noteWords] = process.argv.slice(2);
  if (!email || !isPlan(plan)) {
    console.error('Usage: npm run grant-plan -- <email> <beta|pro|lifetime> [note]');
    process.exitCode = 1;
    return;
  }
  const note = noteWords.join(' ').trim() || null;
  const supabase = getWorkerClient();

  const { data: profile, error: lookupError } = await supabase
    .from('profiles')
    .select('id, email')
    .ilike('email', email.trim())
    .maybeSingle();
  if (lookupError) throw new Error(`looking up ${email} failed: ${lookupError.message}`);
  if (!profile) {
    console.error(`No account with the email ${email}.`);
    process.exitCode = 1;
    return;
  }

  const current = async () =>
    (await supabase.from('user_plans').select('plan').eq('user_id', profile.id).maybeSingle()).data?.plan ?? 'beta';
  const before = await current();

  const { error } =
    plan === 'beta'
      ? await supabase.from('user_plans').delete().eq('user_id', profile.id)
      : await supabase
          .from('user_plans')
          .upsert({ user_id: profile.id, plan, note, granted_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw new Error(`granting ${plan} failed: ${error.message}`);

  console.log(`${profile.email}: ${before} -> ${await current()}`);
}

main().catch((err) => {
  console.error('[grant-plan] failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

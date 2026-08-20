import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Button, Card } from '@/components/ui';
import { WeaveMark } from '@/components/WeaveMark';
import { createClient } from '@/lib/supabase/server';

export default async function HomePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('onboarding_completed_at')
      .eq('id', user.id)
      .maybeSingle();

    redirect(profile?.onboarding_completed_at ? '/feed' : '/onboarding');
  }

  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="w-full max-w-lg text-center">
        <div className="flex items-center justify-center gap-2.5">
          <WeaveMark size={34} />
          <h1 className="text-3xl font-bold lowercase tracking-tight">weave</h1>
        </div>
        <p className="mt-3 text-base text-muted">
          Every listing from every board you care about, pulled into one feed and scored against
          what you actually want. Approve, save, deny, or apply — the model learns from every
          decision you make.
        </p>

        <Card className="mt-8 text-left">
          <ul className="space-y-2 text-sm text-muted">
            <li>Aggregates Greenhouse, Lever, Ashby, Remotive, RemoteOK, and more.</li>
            <li>Every job gets a match % with a plain-language reason and a full breakdown.</li>
            <li>Your decisions retrain the model — the feed gets sharper the more you use it.</li>
          </ul>
        </Card>

        <div className="mt-8 flex items-center justify-center gap-3">
          <Link href="/signup">
            <Button>Sign up</Button>
          </Link>
          <Link href="/login">
            <Button variant="secondary">Log in</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

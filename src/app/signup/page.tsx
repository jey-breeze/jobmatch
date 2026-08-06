import { Card } from '@/components/ui';
import { SignupForm } from './SignupForm';
import { sanitizeNext } from '../auth/resolve-redirect';

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const next = sanitizeNext(params.next) ?? '/onboarding';

  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <h1 className="mb-6 text-lg font-semibold">Create your JobMatch account</h1>
        <SignupForm next={next} />
      </Card>
    </div>
  );
}

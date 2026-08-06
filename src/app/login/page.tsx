import { Card } from '@/components/ui';
import { LoginForm } from './LoginForm';
import { sanitizeNext } from '../auth/resolve-redirect';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const params = await searchParams;
  const next = sanitizeNext(params.next) ?? '/feed';
  const initialError = params.error ?? null;

  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <h1 className="mb-6 text-lg font-semibold">Sign in to JobMatch</h1>
        <LoginForm next={next} initialError={initialError} />
      </Card>
    </div>
  );
}

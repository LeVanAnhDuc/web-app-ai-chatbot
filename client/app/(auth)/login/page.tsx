import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/auth/login-form';
import { safeNext } from '@/lib/safe-next';
import { getCurrentUser } from '@/lib/server-api';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  const target = safeNext(Array.isArray(next) ? next[0] : next);
  if (await getCurrentUser()) redirect(target);
  return <LoginForm next={target} />;
}

import { redirect } from 'next/navigation';
import { RegisterForm } from '@/components/auth/register-form';
import { safeNext } from '@/lib/safe-next';
import { getCurrentUser } from '@/lib/server-api';

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  const target = safeNext(Array.isArray(next) ? next[0] : next);
  if (await getCurrentUser()) redirect(target);
  return <RegisterForm next={target} />;
}

'use client';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { AppShell } from '@/components/app-shell';
import { LoadError, PageSkeleton } from '@/components/ui';
import { errorMessage } from '@/lib/api';
import { SessionProvider, useMeQuery } from '@/lib/session';

export default function AppLayout({ children }: { children: ReactNode }) {
  const { data, error, mutate } = useMeQuery();
  const router = useRouter();
  useEffect(() => {
    if (data?.role === 'ADMIN') router.replace('/admin');
    // Accounts created before sign-up collected a password finish that step first.
    else if (data && !data.hasPassword) router.replace('/auth/set-password');
  }, [data, router]);

  if (error) return <div className="mx-auto max-w-3xl p-6"><LoadError message={errorMessage(error)} retry={() => mutate()} /></div>;
  if (!data || data.role === 'ADMIN' || !data.hasPassword) return <div className="mx-auto max-w-7xl p-6"><PageSkeleton /></div>;
  return (
    <SessionProvider me={data} refresh={mutate}>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}

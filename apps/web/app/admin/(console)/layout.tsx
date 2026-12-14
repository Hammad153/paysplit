'use client';
import clsx from 'clsx';
import { UserAvatar } from '@/components/user-avatar';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { PageSkeleton } from '@/components/ui';
import { SessionProvider, useMeQuery } from '@/lib/session';

/** Board Admin header (6464:17770): logo left, Overview / Manage Users / Settings centred, name chip right. */
const NAV = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/users', label: 'Manage Users' },
  { href: '/admin/audit', label: 'Audit Log' },
  { href: '/admin/settings', label: 'Settings' },
];

export default function AdminLayout({ children }: { children: ReactNode }) {
  const { data: me, error, mutate } = useMeQuery();
  const router = useRouter();
  const path = usePathname();
  useEffect(() => {
    if (error || (me && me.role !== 'ADMIN')) router.replace(me ? '/dashboard' : '/admin/sign-in');
  }, [me, error, router]);
  if (!me || me.role !== 'ADMIN')
    return (
      <div className="p-6">
        <PageSkeleton />
      </div>
    );
  const active = (h: string) => (h === '/admin' ? path === h : path.startsWith(h));
  return (
    <SessionProvider me={me} refresh={mutate}>
      <div className="min-h-dvh bg-[#fafbff]">
        <header className="sticky top-0 z-30 border-b border-[#e4e4e4] bg-white">
          <div className="flex h-[62px] items-center gap-[16px] px-[16px] md:px-[36px]">
            <Link href="/admin" className="flex items-center gap-[8px] text-[18px] font-medium text-[#171918]">
              <Image src="/figma/logo-blue.svg" alt="" width={28} height={28} /> Paysplit
            </Link>
            <nav aria-label="Admin" className="mx-auto hidden h-full md:flex">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href} className={clsx('flex h-full items-center border-b-[3px] px-[12px] text-[14px]', active(n.href) ? 'border-[#33a7f5] font-semibold text-[#171918]' : 'border-transparent text-[#344054]')}>
                  {n.label}
                </Link>
              ))}
            </nav>
            <Link href="/admin/settings" className="ml-auto flex h-[40px] items-center gap-[8px] rounded-[10px] border border-[#e4e4e4] px-[12px] text-[14px] text-[#171918] md:ml-0">
              <UserAvatar me={me} size={24} />
              {me.firstName}
            </Link>
          </div>
          <nav aria-label="Admin" className="flex border-t border-[#f0f0f0] md:hidden">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className={clsx('flex h-[44px] flex-1 items-center justify-center border-b-[3px] text-[14px]', active(n.href) ? 'border-[#33a7f5] font-semibold' : 'border-transparent text-[#344054]')}>
                {n.label}
              </Link>
            ))}
          </nav>
        </header>
        {/* Board screens bleed edge to edge; detail and ledger pages not on the board keep the padded column. */}
        <main className={['/admin', '/admin/users', '/admin/settings'].includes(path) ? '' : 'mx-auto max-w-7xl px-3 py-6 sm:px-6'}>{children}</main>
      </div>
    </SessionProvider>
  );
}

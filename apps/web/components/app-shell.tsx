'use client';
import clsx from 'clsx';
import { AccountModal } from './account-modal';
import { UserAvatar } from '@/components/user-avatar';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import useSWR from 'swr';
import { fetcher } from '@/lib/api';
import { useMe } from '@/lib/session';


const NAV = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/transactions', label: 'Transactions' },
  { href: '/destinations', label: 'Destination' },
  { href: '/rules', label: 'Split Rules' },
];

/** Routes already rebuilt from the board (they own their layout). Grows as each screen is rebuilt. */
const BLEED = ['/onboarding', '/dashboard', '/transactions', '/destinations', '/rules', '/settings'];
/** Board highlights the Dashboard tab on these pages (KYC breadcrumb: Dashboard / Onboarding). */
const BLEED_UNDER_DASHBOARD = ['/onboarding'];

export function AppShell({ children }: { children: ReactNode }) {
  const { me } = useMe();
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const { data: notes } = useSWR<{ unread: number }>('/notifications?pageSize=1', fetcher, { refreshInterval: 60_000 });

  useEffect(() => {
    setMenu(false);
  }, [path]);

  // Pages rebuilt from the board lay out their own full-width body (Figma 1440 frame: 36px gutter, 1400 panel).
  const bleed = BLEED.some((b) => path.startsWith(b));
  return (
    <div className="min-h-dvh bg-[#fbfdff]">
      {/* Figma "Navigation" 6096:31262 */}
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between border-b border-[#e4e4e4] bg-white px-[12px] md:h-[63px] md:flex-nowrap md:px-[36px]">
        <div className="flex h-[56px] items-center gap-[9px] md:h-auto md:w-[216px]">
          <Link href="/dashboard" className="flex items-center gap-[9px]">
            <Image src="/figma/logo-blue.svg" alt="" width={30} height={30} />
            <span className="text-[16px] font-medium text-[#171918]">Paysplit</span>
          </Link>
        </div>
        <nav className="order-last -mx-[12px] flex h-[48px] w-[calc(100%+24px)] items-end overflow-x-auto px-[4px] [scrollbar-width:none] md:order-none md:mx-0 md:h-[62px] md:w-[482px] md:justify-center md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden" aria-label="Main">
          {NAV.map((n) => {
            const on = path.startsWith(n.href) || (n.href === '/dashboard' && BLEED_UNDER_DASHBOARD.some((b) => path.startsWith(b)));
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={on ? 'page' : undefined}
                className={clsx('whitespace-nowrap px-[12px] text-[14px] text-[#171918]', on ? 'border-b-4 border-[#33a7f5] pb-[10px] pt-[14px] font-semibold md:pb-[19px] md:pt-[23px]' : 'py-[14px] hover:text-[#33a7f5] md:py-[23px]')}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center justify-end gap-[12px] md:w-[216px]">
          <Link href="/notifications" className="relative flex size-[40px] items-center justify-center rounded-[12px] border border-[#e4e4e4]" aria-label={`Notifications${notes?.unread ? `, ${notes.unread} unread` : ''}`}>
            <Image src="/figma/bell.svg" alt="" width={20} height={20} />
            {!!notes?.unread && <span className="absolute right-[6px] top-[6px] size-[8px] rounded-full bg-[#f04438]" />}
          </Link>
          <Link href="/transactions" className="hidden size-[40px] items-center justify-center rounded-[12px] border border-[#e4e4e4] md:flex" aria-label="Search transactions">
            <Image src="/figma/search.svg" alt="" width={20} height={20} />
          </Link>
          <div className="relative" ref={menuRef}>
            <button onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-haspopup="dialog" className="flex h-[40px] items-center gap-[8px] rounded-[12px] border border-[#e4e4e4] px-[12px]" aria-label="Account menu">
              <UserAvatar me={me} size={23} />
              <span className="hidden text-[14px] text-[#171918] sm:inline">{me.firstName}</span>
            </button>
            {menu && <AccountModal onClose={() => setMenu(false)} />}
          </div>
        </div>
      </header>
      {bleed ? <main>{children}</main> : <main className="mx-auto max-w-7xl px-3 pb-8 pt-6 sm:px-6 sm:pt-8">{children}</main>}
    </div>
  );
}

'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { TopRightLayer } from './top-right-layer';

/**
 * Second step of sign-out (board 6170:44337). The first step is the "Log Out" / "Sign Out" control that opens this,
 * so nobody is signed out by a single stray tap. Local sign-out happens even if the server call fails.
 */
export function SignOutDialog({ onCancel, to = '/auth/sign-in', what = 'your account' }: { onCancel: () => void; to?: string; what?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const btn = 'flex h-[60px] items-center justify-center rounded-[12px] text-[16px]';
  async function signOut() {
    if (busy) return;
    setBusy(true);
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    router.replace(to);
  }
  return (
    <TopRightLayer label="Sign out" onClose={onCancel}>
      <div className="border-b border-[#e4e4e4] px-[24px] pb-[16px] pt-[24px]">
        <p className="text-[18px] font-medium text-[#101828]">Leave your PaySplit session?</p>
        <p className="mt-[4px] text-[14px] leading-[20px] text-[#475467]">You&apos;ll need to enter your email and password again to access {what}.</p>
      </div>
      <div className="grid grid-cols-2 gap-[12px] p-[24px]">
        <button type="button" onClick={onCancel} className={`${btn} border border-[#d0d5dd] text-[#344054]`}>
          Cancel
        </button>
        <button type="button" onClick={signOut} disabled={busy} className={`${btn} bg-[#33a7f5] text-white disabled:opacity-60`}>
          {busy ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </TopRightLayer>
  );
}

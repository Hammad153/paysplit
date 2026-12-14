'use client';
import clsx from 'clsx';
import { useState } from 'react';
import type { Me } from '@/lib/types';

/** Profile photo from the onboarding selfie, or the person's initials when there is none (or it fails to load). */
export function UserAvatar({ me, size, className }: { me: Pick<Me, 'firstName' | 'lastName' | 'avatarUrl'>; size: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  const initials = `${me.firstName[0] ?? ''}${me.lastName[0] ?? ''}`.toUpperCase();
  const box = clsx('flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#33a7f5] font-semibold text-white', className);
  return (
    <span className={box} style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size / 2.8)) }}>
      {me.avatarUrl && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element -- private, session-bound image served by our own API; next/image would cache it publicly
        <img src={me.avatarUrl} alt="" width={size} height={size} className="size-full object-cover" onError={() => setBroken(true)} />
      ) : (
        initials
      )}
    </span>
  );
}

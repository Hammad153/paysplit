'use client';
import { useEffect, useRef, type ReactNode } from 'react';

/**
 * Board popovers (account card, sign-out confirm, Complete Onboarding) open at the top-right corner on tablet and
 * desktop, under the header chip, and as a bottom sheet on phones. Escape and the backdrop close it; focus moves in
 * and is restored on close.
 */
export function TopRightLayer({ label, onClose, children, width = 400 }: { label: string; onClose: () => void; children: ReactNode; width?: number }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('button,a')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus();
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/40 md:bg-black/20" />
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        style={{ ['--w' as string]: `${width}px` }}
        className="absolute inset-x-0 bottom-0 max-h-[90dvh] overflow-y-auto rounded-t-[20px] bg-white shadow-[0_20px_40px_rgba(16,24,40,0.16)] md:inset-x-auto md:bottom-auto md:right-[36px] md:top-[72px] md:w-[var(--w)] md:rounded-[20px]"
      >
        {children}
      </div>
    </div>
  );
}

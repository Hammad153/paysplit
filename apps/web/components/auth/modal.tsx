'use client';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, type FormEvent, type ReactNode } from 'react';

/**
 * Auth modal, Figma "Modal" 6016:25416 family. Backdrop is Figma "Rectangle 1071": black at 40%.
 * Escape and the X go back to the landing page.
 */
export function AuthModal({
  title,
  sub,
  width = 540,
  onSubmit,
  error,
  children,
  actions,
  header,
}: {
  title: string;
  sub?: ReactNode;
  width?: number;
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void;
  error?: string | null;
  children?: ReactNode;
  actions?: ReactNode;
  header?: ReactNode;
}) {
  const router = useRouter();
  const titleId = useId();
  const panel = useRef<HTMLFormElement>(null);

  useEffect(() => {
    panel.current?.querySelector<HTMLElement>('input, button[type=submit]')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && router.push('/');
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[rgba(0,0,0,0.4)] p-4 shadow-[0px_0px_1px_0px_rgba(0,0,0,0.25)]">
      <form
        ref={panel}
        noValidate
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={onSubmit ?? ((e) => e.preventDefault())}
        style={{ maxWidth: width }}
        className="relative flex w-full flex-col items-center overflow-clip rounded-[20px] bg-white shadow-[0px_20px_24px_-4px_rgba(16,24,40,0.1),0px_8px_8px_-4px_rgba(16,24,40,0.04)]"
      >
        {header}
        <div className="flex w-full flex-col items-center gap-[16px] px-[24px] pt-[24px]">
          {!header && <Image src="/figma/logo-dark.svg" alt="" width={48} height={48} />}
          <div className="flex w-full flex-col items-center gap-[4px] text-center">
            <h2 id={titleId} className={`text-[24px] font-medium leading-[28px] ${header ? 'text-[#101828]' : 'text-black'}`}>
              {title}
            </h2>
            {sub && <p className="text-[14px] leading-[20px] text-[#475467]">{sub}</p>}
          </div>
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={() => router.push('/')}
          className="absolute right-[16px] top-[16px] flex items-center justify-center rounded-[8px] p-[10px] hover:bg-[#f2f4f7]"
        >
          <Image src="/figma/x-close.svg" alt="" width={24} height={24} />
        </button>
        <div className="h-[20px] w-full" />
        {error && (
          <p role="alert" className="mx-[24px] mb-[16px] self-stretch rounded-[12px] border border-[#fda29b] bg-[#fef3f2] px-[14px] py-[10px] text-[14px] leading-[20px] text-[#b42318]">
            {error}
          </p>
        )}
        {children && <div className="flex w-full flex-col items-start px-[24px]">{children}</div>}
        {actions && (
          <div className="flex w-full flex-col items-start pt-[32px]">
            {/* eslint-disable-next-line @next/next/no-img-element -- stretched SVG divider asset from the board */}
            <img src={width > 540 ? '/figma/divider-wide.svg' : '/figma/divider.svg'} alt="" className="block h-[25px] w-full" />
            <div className="flex w-full flex-col items-center gap-[12px] px-[24px] pb-[24px]">{actions}</div>
          </div>
        )}
      </form>
    </div>
  );
}

/** Primary button, Figma "Button" 6016:25555: #33A7F5, 60px, radius 12. */
export function PrimaryButton({ children, busy, type = 'submit', onClick }: { children: ReactNode; busy?: boolean; type?: 'submit' | 'button'; onClick?: () => void }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={busy}
      aria-busy={busy}
      className="flex h-[60px] w-full items-center justify-center gap-2 rounded-[12px] bg-[#33a7f5] px-[18px] py-[10px] text-[16px] font-medium leading-[24px] text-white shadow-[0px_1px_2px_0px_rgba(16,24,40,0.05)] disabled:opacity-70"
    >
      {busy && <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden />}
      {children}
    </button>
  );
}

/** Secondary button, Figma "Button" 6026:26878: white, #D0D5DD border. */
export function SecondaryButton({ children, onClick, busy }: { children: ReactNode; onClick: () => void; busy?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      className="flex h-[60px] w-full items-center justify-center rounded-[12px] border border-[#d0d5dd] bg-white px-[18px] py-[10px] text-[16px] leading-[24px] text-[#344054] shadow-[0px_1px_2px_0px_rgba(16,24,40,0.05)] disabled:opacity-70"
    >
      {children}
    </button>
  );
}

/** "Don't have an account? Create One" footer line. */
export function SwitchLine({ text, link, href }: { text: string; link: string; href: string }) {
  const router = useRouter();
  return (
    <p className="text-center text-[16px] leading-[1.5] text-[#6c6c6c]">
      {text}{' '}
      <button type="button" onClick={() => router.push(href)} className="font-semibold text-[#33a7f5] underline">
        {link}
      </button>
    </p>
  );
}

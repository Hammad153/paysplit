'use client';
import { CheckCircle2, XCircle } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './ui';

type Toast = { id: number; tone: 'ok' | 'bad'; text: string };
const ToastCtx = createContext<(tone: Toast['tone'], text: string) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export interface ConfirmOptions {
  title: string;
  body?: string;
  /** Allowlisted summary rows. Never put passwords or ID numbers here. */
  fields?: { label: string; value: string }[];
  confirmLabel: string;
  danger?: boolean;
}
const ConfirmCtx = createContext<(o: ConfirmOptions) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

/** One toast stack and one confirm dialog for the whole app. The dialog opens on Cancel. */
export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((tone: Toast['tone'], text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, tone, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  const dialog = useRef<HTMLDialogElement>(null);
  const cancelBtn = useRef<HTMLButtonElement>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const opener = useRef<Element | null>(null);
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const pathname = usePathname();

  const close = useCallback((v: boolean) => {
    resolver.current?.(v);
    resolver.current = null;
    dialog.current?.close();
    setOpts(null);
    (opener.current as HTMLElement | null)?.focus?.();
  }, []);

  const confirm = useCallback((o: ConfirmOptions) => {
    if (resolver.current) resolver.current(false);
    opener.current = document.activeElement;
    setOpts(o);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
      requestAnimationFrame(() => {
        dialog.current?.showModal();
        cancelBtn.current?.focus();
      });
    });
  }, []);

  useEffect(() => {
    if (resolver.current) close(false);
  }, [pathname, close]);

  return (
    <ToastCtx.Provider value={push}>
      <ConfirmCtx.Provider value={confirm}>
        {children}
        <dialog
          ref={dialog}
          onCancel={(e) => {
            e.preventDefault();
            close(false);
          }}
          onClick={(e) => e.target === dialog.current && close(false)}
          className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink"
        >
          {opts && (
            <div className="p-6">
              <h2 className="text-lg font-semibold">{opts.title}</h2>
              {opts.body && <p className="mt-2 text-sm text-muted">{opts.body}</p>}
              {opts.fields && (
                <dl className="mt-4 divide-y divide-line rounded-xl border border-line text-sm">
                  {opts.fields.map((f) => (
                    <div key={f.label} className="flex justify-between gap-4 px-4 py-2.5">
                      <dt className="text-muted">{f.label}</dt>
                      <dd className="text-right font-medium tabular">{f.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <div className="mt-6 grid grid-cols-2 gap-3">
                <Button ref={cancelBtn} variant="secondary" onClick={() => close(false)}>
                  Cancel
                </Button>
                <Button variant={opts.danger ? 'danger' : 'primary'} onClick={() => close(true)}>
                  {opts.confirmLabel}
                </Button>
              </div>
            </div>
          )}
        </dialog>
        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="pointer-events-auto flex max-w-md items-center gap-2 rounded-xl border border-line bg-surface px-4 py-3 text-sm shadow-lg">
              {t.tone === 'ok' ? <CheckCircle2 className="size-4 text-ok" /> : <XCircle className="size-4 text-bad" />}
              {t.text}
            </div>
          ))}
        </div>
      </ConfirmCtx.Provider>
    </ToastCtx.Provider>
  );
}

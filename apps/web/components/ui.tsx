'use client';

import { formatNaira } from '@paysplit/contracts';
import clsx from 'clsx';
import { AlertTriangle, Eye, EyeOff, Loader2 } from 'lucide-react';
import Link from 'next/link';
import {
  forwardRef,
  useId,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react';
import { human, statusTone, type Tone } from '@/lib/labels';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const BUTTON_VARIANT_STYLES: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-white shadow-xs hover:bg-accent-strong',
  secondary: 'bg-surface border border-line text-ink shadow-xs hover:bg-surface-2',
  ghost: 'text-ink hover:bg-surface-2',
  danger: 'bg-bad text-white shadow-xs hover:opacity-90',
};

const TONE_BADGE_STYLES: Record<Tone, string> = {
  ok: 'bg-ok-soft text-ok',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  muted: 'bg-surface-2 text-muted',
  info: 'bg-accent-soft text-accent-strong',
};

function controlClasses(errorMessage?: string): string {
  return clsx(
    'h-[var(--ctl-h)] w-full rounded-xl border bg-surface px-3.5 text-sm text-ink transition-colors placeholder:text-muted/70 focus:border-accent focus:outline-none',
    errorMessage ? 'border-bad' : 'border-line',
  );
}

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; busy?: boolean; block?: boolean }
>(function Button({ variant = 'primary', busy, block, className, children, disabled, ...rest }, ref) {
  return (
    <button
      ref={ref}
      className={clsx(
        'inline-flex h-[var(--ctl-h)] min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-all active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60',
        BUTTON_VARIANT_STYLES[variant],
        block && 'w-full',
        className,
      )}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
});

export function LinkButton({
  href,
  variant = 'primary',
  className,
  children,
}: {
  href: string;
  variant?: ButtonVariant;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={clsx(
        'inline-flex h-[var(--ctl-h)] min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-all',
        BUTTON_VARIANT_STYLES[variant],
        className,
      )}
    >
      {children}
    </Link>
  );
}

export function Field({
  label,
  error,
  hint,
  children,
  id,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
  id: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-err`} className="text-xs text-bad">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  error?: string;
  hint?: string;
  placeholder: string;
};

export function Input({ label, error, hint, id, className, ...rest }: InputProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  return (
    <Field label={label} error={error} hint={hint} id={fieldId}>
      <input
        id={fieldId}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${fieldId}-err` : undefined}
        className={clsx(controlClasses(error), className)}
        {...rest}
      />
    </Field>
  );
}

export function PasswordInput({ label, error, hint, id, ...rest }: InputProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const [revealed, setRevealed] = useState(false);

  return (
    <Field label={label} error={error} hint={hint} id={fieldId}>
      <div className="relative">
        <input
          id={fieldId}
          type={revealed ? 'text' : 'password'}
          aria-invalid={Boolean(error)}
          className={clsx(controlClasses(error), 'pr-11')}
          {...rest}
        />
        <button
          type="button"
          onClick={() => setRevealed((prev) => !prev)}
          className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted hover:text-ink"
          aria-label={revealed ? 'Hide password' : 'Show password'}
        >
          {revealed ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
    </Field>
  );
}

export function MoneyInput({
  label,
  error,
  hint,
  valueKobo,
  onKobo,
  placeholder,
}: {
  label: string;
  error?: string;
  hint?: string;
  valueKobo: number | null;
  onKobo: (kobo: number | null) => void;
  placeholder: string;
}) {
  const fieldId = useId();
  const [rawText, setRawText] = useState(valueKobo != null ? String(valueKobo / 100) : '');

  return (
    <Field label={label} error={error} hint={hint} id={fieldId}>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-sm text-muted">₦</span>
        <input
          id={fieldId}
          inputMode="decimal"
          placeholder={placeholder}
          className={clsx(controlClasses(error), 'pl-8 tabular')}
          value={rawText}
          onChange={(event) => {
            const sanitized = event.target.value.replace(/[^\d.]/g, '');
            setRawText(sanitized);
            const numericValue = Number(sanitized);
            onKobo(sanitized === '' || Number.isNaN(numericValue) ? null : Math.round(numericValue * 100));
          }}
        />
      </div>
    </Field>
  );
}

export function Select({
  label,
  error,
  hint,
  id,
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string; error?: string; hint?: string }) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;

  return (
    <Field label={label} error={error} hint={hint} id={fieldId}>
      <select id={fieldId} className={controlClasses(error)} {...rest}>
        {children}
      </select>
    </Field>
  );
}

export function Card({ className, children, id }: { className?: string; children: ReactNode; id?: string }) {
  return (
    <div
      id={id}
      className={clsx(
        'rounded-[var(--radius)] border border-line bg-surface p-5 shadow-[var(--card-shadow)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Badge({ status, tone, children }: { status?: string; tone?: Tone; children?: ReactNode }) {
  const resolvedTone = tone ?? (status ? (statusTone[status] ?? 'muted') : 'muted');
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium',
        TONE_BADGE_STYLES[resolvedTone],
      )}
    >
      {children ?? (status ? human(status) : '')}
    </span>
  );
}

export function Banner({ tone = 'bad', children, action }: { tone?: Tone; children: ReactNode; action?: ReactNode }) {
  return (
    <div
      role={tone === 'bad' ? 'alert' : 'status'}
      className={clsx('flex flex-wrap items-center gap-3 rounded-xl px-4 py-3 text-sm', TONE_BADGE_STYLES[tone])}
    >
      <AlertTriangle className="size-4 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

export function Money({ kobo, className, signed }: { kobo: number; className?: string; signed?: 'in' | 'out' }) {
  const prefix = signed === 'in' ? '+' : signed === 'out' ? '−' : '';
  return (
    <span className={clsx('tabular', className)}>
      {prefix}
      {formatNaira(kobo)}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx('skeleton rounded-lg', className)} aria-hidden />;
}

export function PageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-4 md:grid-cols-3">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[var(--radius)] border border-dashed border-line bg-surface/50 px-6 py-12 text-center">
      <p className="font-semibold text-ink">{title}</p>
      <p className="max-w-sm text-sm text-muted">{body}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <Banner
      action={
        <Button variant="secondary" onClick={retry}>
          Try again
        </Button>
      }
    >
      {message}
    </Banner>
  );
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
        {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2 max-sm:grid max-sm:w-full max-sm:grid-cols-2">{actions}</div>}
    </div>
  );
}

export function Pagination({
  page,
  totalPages,
  total,
  onPage,
}: {
  page: number;
  totalPages: number;
  total: number;
  onPage: (nextPage: number) => void;
}) {
  if (total === 0) {
    return null;
  }

  const safeTotalPages = Math.max(1, totalPages);
  return (
    <div className="flex items-center justify-between gap-3 pt-4 text-sm text-muted">
      <span>
        Page {page} of {safeTotalPages} · {total} total
      </span>
      <div className="flex gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button variant="secondary" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

export function Tabs<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (nextValue: T) => void;
}) {
  return (
    <div role="tablist" className="inline-flex rounded-xl border border-line bg-surface p-1 shadow-[var(--card-shadow)]">
      {options.map((option) => (
        <button
          key={option.value}
          role="tab"
          aria-selected={value === option.value}
          onClick={() => onChange(option.value)}
          className={clsx(
            'min-h-9 rounded-lg px-4 text-sm font-medium transition-colors',
            value === option.value ? 'bg-accent text-white' : 'text-muted hover:text-ink',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

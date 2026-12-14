'use client';
import { BENEFICIARY_CATEGORIES, WALLET_CATEGORIES, WALLET_COLORS, beneficiarySchema, formatNaira, parseNairaToKobo, profileSchema, ruleSchema, walletSchema, type WalletColor } from '@paysplit/contracts';
import clsx from 'clsx';
import Image from 'next/image';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import useSWR from 'swr';
import { api, errorMessage, fetcher } from '@/lib/api';
import { catLabel } from '@/lib/categories';
import { useMe } from '@/lib/session';
import type { Wallet } from '@/lib/types';
import { useForm } from '@/lib/use-form';

/**
 * Figma "Configure your Salary Partitions" modal: 6113:34494 Income, 6142:38264 Wallets,
 * 6148:38951 Recipients, 6156:39916 Rules. PRD FR-08, FR-09, FR-12, FR-14 to FR-16.
 * The faded "Link Account" frames (6138:36796, 6142:37575) are not built: see decisions log D23.
 */
type Step = 0 | 1 | 2 | 3;
const STEPS = [
  { key: 'income', title: 'Income', sub: 'Salary Info' },
  { key: 'wallet', title: 'Wallets', sub: 'Savings Pocket' },
  { key: 'recipients', title: 'Recipients', sub: 'Beneficiary' },
  { key: 'rules', title: 'Rules', sub: 'Split Strategy' },
] as const;
const ICON_ON = ['step-income-on', 'step-wallet-on', 'step-recipients-on', 'step-rules-on'];
const ICON_OFF = ['step-income-on', 'step-wallet-off', 'step-recipients-off', 'step-rules-off'];
export const COLOR_HEX: Record<WalletColor, string> = { GREEN: '#12b76a', BLUE: '#33a7f5', PURPLE: '#7a5af8', ORANGE: '#f79009', RED: '#f04438', YELLOW: '#fdb022', GREY: '#98a2b3' };
const ordinal = (d: number) => `${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`;

const label = 'text-[14px] font-medium leading-[20px] text-[#344054]';
const box = (error?: string) =>
  clsx('flex h-[60px] w-full items-center gap-[8px] rounded-[12px] border bg-white px-[14px] shadow-[0px_1px_2px_0px_rgba(16,24,40,0.05)]', error ? 'border-[#fda29b]' : 'border-[#d0d5dd] focus-within:border-[#33a7f5]');
const input = 'min-w-0 flex-1 bg-transparent text-[16px] leading-[24px] text-[#101828] outline-none placeholder:text-[#667085]';

function Field({ id, title, error, children, className }: { id?: string; title: string; error?: string; children: ReactNode; className?: string }) {
  return (
    <div className={clsx('flex min-w-0 flex-1 flex-col gap-[6px]', className)}>
      <label htmlFor={id} className={label}>{title}</label>
      {children}
      {error && <p className="text-[14px] leading-[20px] text-[#d92d20]">{error}</p>}
    </div>
  );
}

function Select({ id, value, onChange, error, children, swatch }: { id: string; value: string; onChange: (v: string) => void; error?: string; children: ReactNode; swatch?: string }) {
  return (
    <div className={clsx(box(error), 'relative')}>
      {swatch && <span className="size-[30px] shrink-0 rounded-full" style={{ background: swatch }} aria-hidden />}
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} className={clsx(input, 'appearance-none pr-[32px]', !value && 'text-[#667085]')}>
        {children}
      </select>
      <Image src="/figma/chevron-down.svg" alt="" width={24} height={24} className="pointer-events-none absolute right-[14px]" />
    </div>
  );
}

function Alert({ children }: { children: ReactNode }) {
  return <p role="alert" className="w-full rounded-[12px] border border-[#fda29b] bg-[#fef3f2] px-[14px] py-[10px] text-[14px] leading-[20px] text-[#b42318]">{children}</p>;
}

function Buttons({ left, onLeft, right, busy, disabled, single }: { left?: string; onLeft?: () => void; right: string; busy?: boolean; disabled?: boolean; single?: boolean }) {
  return (
    <div className="flex w-full flex-col">
      <div className="h-[25px] w-full pb-[24px]"><div className="h-px w-full bg-[#e4e6eb]" /></div>
      <div className={clsx('grid w-full gap-[12px] px-[24px] pb-[24px]', single ? 'grid-cols-1' : 'grid-cols-2')}>
        {!single && (
          <button type="button" onClick={onLeft} className="h-[60px] rounded-[12px] border border-[#d0d5dd] bg-white text-[16px] text-[#344054] shadow-[0px_1px_2px_0px_rgba(16,24,40,0.05)]">
            {left}
          </button>
        )}
        <button type="submit" disabled={busy || disabled} aria-busy={busy} className="flex h-[60px] items-center justify-center gap-2 rounded-[12px] bg-[#33a7f5] text-[16px] font-medium text-white shadow-[0px_1px_2px_0px_rgba(16,24,40,0.05)] disabled:opacity-60">
          {busy && <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden />}
          {right}
        </button>
      </div>
    </div>
  );
}

export function SetupChecklist({ onClose, onDone }: { onClose: () => void; onDone: (ruleActive: boolean) => void }) {
  const { me, refresh } = useMe();
  const [step, setStep] = useState<Step>(0);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    dialog.current?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[rgba(0,0,0,0.4)] p-[12px] backdrop-blur-[4px] sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="setup-title" className="relative flex w-full max-w-[678px] flex-col overflow-clip rounded-[20px] bg-white shadow-[0px_20px_24px_-4px_rgba(16,24,40,0.1),0px_8px_8px_-4px_rgba(16,24,40,0.04)] outline-none">
        {/* Header with the board's texture faded into white (6153:39817) */}
        <div className="relative w-full pb-[20px] pt-[48px]">
          {/* White fill, image in luminosity blend rotated 270°, then white fading out towards the top. */}
          <div className="absolute inset-x-0 top-0 isolate h-[120px] overflow-hidden bg-white" aria-hidden>
            <div className="absolute left-1/2 top-1/2 h-[max(100vw,678px)] w-[120px] -translate-x-1/2 -translate-y-1/2 rotate-[270deg] bg-[url('/figma/setup-header.jpg')] bg-cover bg-center mix-blend-luminosity" />
            <div className="absolute inset-0 bg-[linear-gradient(to_top,#fff_35.4%,rgba(255,255,255,0.892)_50.2%,rgba(255,255,255,0.699)_64%,rgba(255,255,255,0)_100%)]" />
          </div>
          <div className="relative flex flex-col items-center gap-[4px] px-[24px] text-center font-[family-name:var(--font-dm)]">
            <h2 id="setup-title" className="text-[20px] font-semibold leading-[28px] text-[#0f1728] sm:text-[24px]">Configure your Salary Partitions</h2>
            <p className="text-[14px] leading-[20px] text-[#475466]">Complete 4 steps to activate automated payroll distribution.</p>
          </div>
        </div>
        <ol className="flex w-full justify-center gap-[2px] px-[8px] pb-[20px] sm:gap-[10px]" aria-label="Setup progress">
          {STEPS.map((s, i) => (
            <li key={s.key} aria-current={i === step ? 'step' : undefined} className="relative flex w-[84px] flex-col items-center gap-[8px] sm:w-[114px]">
              {i < 3 && (
                <span className="absolute left-[calc(50%+24px)] top-[24px] flex h-px w-[calc(100%-38px)] items-center sm:w-[calc(100%-38px)]" aria-hidden>
                  <span className={clsx('h-[2px] flex-1', i < step ? 'bg-[#32a7f4]' : i === step ? 'bg-[#32a7f4]' : 'bg-[#e9e9e9]')} style={i === step ? { flex: '0 0 50%' } : undefined} />
                  {i === step && <span className="size-[10px] shrink-0 rounded-full bg-[#32a7f4]" />}
                  {i === step && <span className="h-px flex-1 bg-[#e9e9e9]" />}
                </span>
              )}
              <span className={clsx('relative flex size-[48px] items-center justify-center rounded-[12px]', i <= step ? 'bg-[#d1ecff]' : 'border border-[#c8c8c8] bg-white')}>
                <Image src={`/figma/${i <= step ? ICON_ON[i] : ICON_OFF[i]}.svg`} alt="" width={24} height={24} />
              </span>
              <span className="flex flex-col items-center gap-[4px] text-center">
                <span className={clsx('text-[14px] leading-[19px] sm:text-[16px]', i <= step ? 'text-black' : 'text-[#1c1c1c]')}>{s.title}</span>
                <span className={clsx('text-[11px] leading-[14px] sm:text-[12px]', i <= step ? 'text-black' : 'text-[#525252]')}>{s.sub}</span>
              </span>
            </li>
          ))}
        </ol>
        {step === 0 && <IncomeStep onSkip={() => setStep(1)} onNext={async () => (await refresh(), setStep(1))} me={me} />}
        {step === 1 && <WalletStep onBack={() => setStep(0)} onNext={(w) => (setWallet(w), setStep(2))} />}
        {step === 2 && <RecipientStep onBack={() => setStep(1)} onNext={() => setStep(3)} />}
        {step === 3 && <RuleStep preset={wallet} onDone={async (active) => (await refresh(), onDone(active))} />}
      </div>
    </div>
  );
}

function Body({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex w-full flex-col gap-[20px] px-[24px] pb-[24px]">
      <h3 className="font-[family-name:var(--font-dm)] text-[18px] font-medium leading-[28px] text-[#0f1728]">{title}</h3>
      {children}
    </div>
  );
}

function IncomeStep({ me, onSkip, onNext }: { me: ReturnType<typeof useMe>['me']; onSkip: () => void; onNext: () => Promise<void> }) {
  const f = useForm(profileSchema);
  const [employer, setEmployer] = useState(me.employerName ?? '');
  const [salary, setSalary] = useState(me.monthlySalaryKobo ? formatNaira(me.monthlySalaryKobo).replace(/\.00$/, '') : '');
  const [day, setDay] = useState(me.expectedSalaryDay ? String(me.expectedSalaryDay) : '');
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const kobo = salary.trim() ? parseNairaToKobo(salary) : null;
        if (salary.trim() && kobo === null) return f.setError('Enter the monthly salary as a number, for example 850,000.');
        const ok = await f.submit(
          { employerName: employer.trim() || null, monthlySalaryKobo: kobo, expectedSalaryDay: day ? Number(day) : undefined },
          (d) => api('/me/profile', { method: 'PATCH', body: d }),
        );
        if (ok !== undefined) await onNext();
      }}
    >
      <Body title="Salary Income Source">
        {f.error && <Alert>{f.error}</Alert>}
        <Field id="employer" title="Employer" error={f.fieldErrors.employerName}>
          <div className={box(f.fieldErrors.employerName)}>
            <input id="employer" className={input} placeholder="Talent Nation" maxLength={120} autoComplete="organization" value={employer} onChange={(e) => setEmployer(e.target.value)} />
          </div>
        </Field>
        <div className="flex w-full flex-col gap-[20px] sm:flex-row">
          <Field id="salary" title="Monthly Salary Amount" error={f.fieldErrors.monthlySalaryKobo}>
            <div className={box(f.fieldErrors.monthlySalaryKobo)}>
              <input id="salary" className={input} inputMode="decimal" placeholder="₦850,000" maxLength={16} value={salary} onChange={(e) => setSalary(e.target.value.replace(/[^\d.,₦]/g, ''))} />
            </div>
          </Field>
          <Field id="payday" title="Expected Payday Day of Month" error={f.fieldErrors.expectedSalaryDay}>
            <Select id="payday" value={day} onChange={setDay} error={f.fieldErrors.expectedSalaryDay}>
              <option value="">Select day</option>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>{ordinal(d)}</option>
              ))}
            </Select>
          </Field>
        </div>
        <p className="text-[14px] leading-[20px] text-[#475467]">The payday is a reminder date only. Splits run when your salary actually arrives. Short months use their last day.</p>
      </Body>
      <Buttons left="Skip" onLeft={onSkip} right="Next" busy={f.busy} />
    </form>
  );
}

function WalletStep({ onBack, onNext }: { onBack: () => void; onNext: (w: Wallet) => void }) {
  const f = useForm(walletSchema);
  const [v, setV] = useState({ name: '', category: 'EMERGENCY', target: '', noTarget: false, color: 'GREEN' as WalletColor });
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const kobo = v.noTarget || !v.target.trim() ? null : parseNairaToKobo(v.target);
        if (!v.noTarget && v.target.trim() && kobo === null) return f.setError('Enter the target as a number, for example 1,500,000.');
        const w = await f.submit({ name: v.name, category: v.category, targetKobo: kobo, color: v.color }, (d) => api<Wallet>('/wallets', { method: 'POST', body: d }));
        if (w) onNext(w);
      }}
    >
      <Body title="Create First Wallet">
        {f.error && <Alert>{f.error}</Alert>}
        <div className="flex w-full flex-col gap-[20px] sm:flex-row">
          <Field id="wname" title="Wallet Name *" error={f.fieldErrors.name}>
            <div className={box(f.fieldErrors.name)}>
              <input id="wname" className={input} placeholder="e.g Children school fees" maxLength={120} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
            </div>
          </Field>
          <Field id="wcat" title="Select Category" error={f.fieldErrors.category}>
            <Select id="wcat" value={v.category} onChange={(c) => setV({ ...v, category: c })}>
              {WALLET_CATEGORIES.map((c) => <option key={c} value={c}>{catLabel(c)}</option>)}
            </Select>
          </Field>
        </div>
        <div className="flex w-full flex-col gap-[20px] sm:flex-row">
          <Field id="wtarget" title="Budget Target Amount (₦)" error={f.fieldErrors.targetKobo}>
            <div className={clsx(box(f.fieldErrors.targetKobo), v.noTarget && 'opacity-50')}>
              <input id="wtarget" className={input} inputMode="decimal" placeholder="e.g ₦1,500,000" maxLength={16} disabled={v.noTarget} value={v.target} onChange={(e) => setV({ ...v, target: e.target.value.replace(/[^\d.,₦]/g, '') })} />
            </div>
            <label className="flex min-h-[24px] items-center gap-[8px] text-[14px] text-[#344054]">
              <input type="checkbox" checked={v.noTarget} onChange={(e) => setV({ ...v, noTarget: e.target.checked })} className="size-[16px] rounded-[4px] border-[#d0d5dd] accent-[#33a7f5]" />
              No Targeted Amount
            </label>
          </Field>
          <Field id="wcolor" title="Accent Color">
            <Select id="wcolor" value={v.color} onChange={(c) => setV({ ...v, color: c as WalletColor })} swatch={COLOR_HEX[v.color]}>
              {WALLET_COLORS.map((c) => <option key={c} value={c}>{c[0] + c.slice(1).toLowerCase()}</option>)}
            </Select>
          </Field>
        </div>
      </Body>
      <Buttons left="Go Back" onLeft={onBack} right="Next" busy={f.busy} />
    </form>
  );
}

function RecipientStep({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const f = useForm(beneficiarySchema);
  const { data: banks, error: banksErr, mutate: retryBanks } = useSWR<{ code: string; name: string }[]>('/banks', fetcher);
  const [v, setV] = useState({ bankCode: '', accountNumber: '', category: 'FAMILY', narration: '' });
  const [resolved, setResolved] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [resolveErr, setResolveErr] = useState<string | null>(null);
  const latest = useRef(0);

  async function resolve(bankCode: string, accountNumber: string) {
    setResolved(null);
    setResolveErr(null);
    if (!bankCode || accountNumber.length !== 10) return;
    const ticket = ++latest.current; // ignore stale answers
    setChecking(true);
    try {
      const r = await api<{ accountName: string }>('/beneficiaries/resolve', { method: 'POST', body: { bankCode, accountNumber } });
      if (ticket === latest.current) setResolved(r.accountName);
    } catch (e) {
      if (ticket === latest.current) setResolveErr(errorMessage(e));
    } finally {
      if (ticket === latest.current) setChecking(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (!resolved) return f.setError('Choose the bank and enter a 10-digit account number so we can confirm the account name.');
        const ok = await f.submit({ ...v, name: resolved, narration: v.narration.trim() || null }, (d) => api('/beneficiaries', { method: 'POST', body: d }));
        if (ok !== undefined) onNext();
      }}
    >
      <Body title="Create First Recipient/Beneficiary">
        {f.error && <Alert>{f.error}</Alert>}
        <div className="flex w-full flex-col gap-[20px] rounded-[20px] border border-[#f0f0f0] p-[20px]">
          <Field id="bank" title="Bank Name *" error={f.fieldErrors.bankCode ?? (banksErr ? 'We could not load the bank list.' : undefined)}>
            <Select id="bank" value={v.bankCode} onChange={(b) => (setV({ ...v, bankCode: b }), resolve(b, v.accountNumber))} error={f.fieldErrors.bankCode}>
              <option value="">{banks ? 'e.g Access bank' : 'Loading banks…'}</option>
              {banks?.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
            </Select>
            {banksErr && <button type="button" onClick={() => retryBanks()} className="self-start text-[14px] text-[#33a7f5] underline">Try again</button>}
          </Field>
          <div className="flex w-full flex-col gap-[20px] sm:flex-row">
            <Field id="acct" title="Account  Number (10 Digits)" error={f.fieldErrors.accountNumber ?? resolveErr ?? undefined}>
              <div className={box(f.fieldErrors.accountNumber ?? resolveErr ?? undefined)}>
                <input
                  id="acct"
                  className={input}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="e.g 1234567898"
                  maxLength={10}
                  value={v.accountNumber}
                  onChange={(e) => {
                    const n = e.target.value.replace(/\D/g, '');
                    setV({ ...v, accountNumber: n });
                    void resolve(v.bankCode, n);
                  }}
                />
              </div>
              {checking && <p className="text-[14px] text-[#475467]">Checking the account name…</p>}
              {resolved && (
                <p className="flex items-center gap-[8px] text-[16px] text-[#079455]">
                  {resolved}
                  <Image src="/figma/tick-green.svg" alt="Confirmed" width={20} height={20} />
                </p>
              )}
            </Field>
            <Field id="bcat" title="Select Category">
              <Select id="bcat" value={v.category} onChange={(c) => setV({ ...v, category: c })}>
                {BENEFICIARY_CATEGORIES.map((c) => <option key={c} value={c}>{catLabel(c)}</option>)}
              </Select>
            </Field>
          </div>
          <Field id="narr" title="Payment Narration / Reference Note (optional)" error={f.fieldErrors.narration}>
            <div className={box(f.fieldErrors.narration)}>
              <input id="narr" className={input} placeholder="e.g., payment for rent" maxLength={100} value={v.narration} onChange={(e) => setV({ ...v, narration: e.target.value })} />
            </div>
          </Field>
        </div>
      </Body>
      <Buttons left="Go Back" onLeft={onBack} right="Create Split Rule" busy={f.busy} />
    </form>
  );
}

function DestCard({ on, icon, title, sub, onClick }: { on: boolean; icon: string; title: string; sub: string; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick} className={clsx('flex min-w-0 flex-1 items-center gap-[12px] rounded-[12px] border p-[12px] text-left', on ? 'border-black' : 'border-[#eaeaea]')}>
      <span className="flex size-[40px] shrink-0 items-center justify-center rounded-[10px] bg-[#f2f4f7]">
        <Image src={`/figma/${icon}.svg`} alt="" width={24} height={24} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[14px] font-medium leading-[20px] text-black">{title}</span>
        <span className="truncate text-[14px] leading-[20px] text-[#667085]">{sub}</span>
      </span>
      {on ? <Image src="/figma/radio-on.svg" alt="" width={24} height={24} /> : <span className="size-[24px] shrink-0 rounded-[12px] border-[1.5px] border-[#e5e7ea]" />}
    </button>
  );
}

function RuleStep({ preset, onDone }: { preset: Wallet | null; onDone: (ruleActive: boolean) => Promise<void> }) {
  const f = useForm(ruleSchema);
  const { data: wallets } = useSWR<Wallet[]>('/wallets', fetcher);
  const { data: bens } = useSWR<{ id: string; name: string; bankName: string }[]>('/beneficiaries', fetcher);
  const [v, setV] = useState({ name: '', priority: '1', type: 'WALLET' as 'WALLET' | 'BENEFICIARY', destinationId: preset?.id ?? '', method: 'FIXED' as 'FIXED' | 'PERCENT', value: '' });
  const [review, setReview] = useState<null | { body: Record<string, unknown>; dest: string }>(null);
  const [activating, setActivating] = useState(false);
  // A draft saved before activation failed is reused on retry, so it never creates a second rule for the destination.
  const [draftId, setDraftId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = v.type === 'WALLET' ? (wallets ?? []).map((w) => ({ id: w.id, label: `${w.name} (current bal: ${formatNaira(w.balanceKobo)})` })) : (bens ?? []).map((b) => ({ id: b.id, label: `${b.name} · ${b.bankName}` }));

  async function activate() {
    if (!review) return;
    setActivating(true);
    setError(null);
    try {
      let id = draftId;
      if (!id) {
        id = (await api<{ id: string }>('/rules', { method: 'POST', body: review.body })).id;
        setDraftId(id);
      }
      await api(`/rules/${id}/activate`, { method: 'POST' });
      await onDone(true);
    } catch (e) {
      setError(`${errorMessage(e)} Your rule is saved as a draft. You can activate it here or later from Split Rules.`);
    } finally {
      setActivating(false);
    }
  }

  if (review) {
    const b = review.body as { name: string; method: string; value: number; priority: number };
    return (
      <form noValidate onSubmit={(e) => (e.preventDefault(), activate())}>
        <Body title="Review your split rule">
          {error && <Alert>{error}</Alert>}
          <dl className="grid w-full grid-cols-[auto_1fr] gap-x-[24px] gap-y-[12px] rounded-[20px] border border-[#f0f0f0] p-[20px] text-[16px]">
            {[
              ['Rule name', b.name],
              ['Destination', review.dest],
              ['Allocation', b.method === 'FIXED' ? formatNaira(b.value) : `${b.value / 100}% of each salary`],
              ['Priority', `${b.priority} (1 runs first)`],
            ].map(([k, val]) => (
              <div key={k} className="contents">
                <dt className="text-[#475467]">{k}</dt>
                <dd className="text-right font-medium text-[#101828]">{val}</dd>
              </div>
            ))}
          </dl>
          <p className="text-[14px] leading-[20px] text-[#475467]">Activating does not move any money now. The rule runs when your next salary arrives.</p>
        </Body>
        <Buttons left={draftId ? 'Finish later' : 'Edit'} onLeft={() => (draftId ? void onDone(false) : setReview(null))} right="Activate rule" busy={activating} />
      </form>
    );
  }

  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        const value = v.method === 'FIXED' ? parseNairaToKobo(v.value) : Math.round(Number(v.value) * 100);
        const body = { name: v.name, destinationType: v.type, destinationId: v.destinationId, method: v.method, value: Number.isFinite(value) && value ? value : 0, priority: Number(v.priority) };
        // Validation only: nothing is saved until the person confirms on the review panel (FR-16).
        const ok = await f.submit(body, async () => true);
        const dest = v.type === 'WALLET' ? wallets?.find((w) => w.id === v.destinationId)?.name : bens?.find((x) => x.id === v.destinationId)?.name;
        if (ok) setReview({ body, dest: dest ?? '' });
      }}
    >
      <Body title="Create First Split Rule">
        {f.error && <Alert>{f.error}</Alert>}
        <div className="flex w-full flex-col gap-[20px] sm:flex-row">
          <Field id="rname" title="Rule Name *" error={f.fieldErrors.name}>
            <div className={box(f.fieldErrors.name)}>
              <input id="rname" className={input} placeholder="e.g Payment for gbese" maxLength={120} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
            </div>
          </Field>
          <Field id="prio" title="Priority" error={f.fieldErrors.priority}>
            <Select id="prio" value={v.priority} onChange={(p) => setV({ ...v, priority: p })}>
              {Array.from({ length: 10 }, (_, i) => i + 1).map((p) => <option key={p} value={p}>{p}</option>)}
            </Select>
          </Field>
        </div>
        <Field title="Destination Type *">
          <div role="radiogroup" aria-label="Destination type" className="flex w-full flex-col gap-[10px] sm:flex-row">
            <DestCard on={v.type === 'WALLET'} icon="dest-wallet" title="Move to Wallet" sub="Internal budget, savings account" onClick={() => setV({ ...v, type: 'WALLET', destinationId: preset?.id ?? '' })} />
            <DestCard on={v.type === 'BENEFICIARY'} icon="dest-people" title="Send to Beneficiary" sub="External bank payout" onClick={() => setV({ ...v, type: 'BENEFICIARY', destinationId: '' })} />
          </div>
        </Field>
        <Field id="dest" title={v.type === 'WALLET' ? 'Select Wallet *' : 'Select Beneficiary *'} error={f.fieldErrors.destinationId ? `Choose a ${v.type === 'WALLET' ? 'wallet' : 'beneficiary'}` : undefined}>
          <Select id="dest" value={v.destinationId} onChange={(d) => setV({ ...v, destinationId: d })} error={f.fieldErrors.destinationId}>
            <option value="">{v.type === 'WALLET' ? 'Select a wallet' : 'Select a beneficiary'}</option>
            {list.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </Select>
        </Field>
        <Field id="amount" title="Allocation Method & Value *" error={f.fieldErrors.value}>
          <div role="tablist" className="flex self-start rounded-[14px] bg-[#f9f9f9] p-[3px]">
            {(['FIXED', 'PERCENT'] as const).map((m) => (
              <button key={m} type="button" role="tab" aria-selected={v.method === m} onClick={() => setV({ ...v, method: m, value: '' })} className={clsx('whitespace-nowrap px-[12px] py-[8px] text-[14px] leading-[1.5]', v.method === m ? 'rounded-[12px] border border-white bg-[rgba(0,0,0,0.05)] font-medium text-black' : 'text-[#888]')}>
                {m === 'FIXED' ? 'Fix Amount (₦)' : 'Percentage (%)'}
              </button>
            ))}
          </div>
          <div className={box(f.fieldErrors.value)}>
            <input id="amount" className={input} inputMode="decimal" placeholder={v.method === 'FIXED' ? 'e.g ₦30,000' : 'e.g 10'} maxLength={16} value={v.value} onChange={(e) => setV({ ...v, value: e.target.value.replace(v.method === 'FIXED' ? /[^\d.,₦]/g : /[^\d.]/g, '') })} />
            {v.method === 'PERCENT' && <span className="text-[16px] text-[#667085]">%</span>}
          </div>
        </Field>
      </Body>
      <Buttons single right="Complete Setup & Launch Dashboard" busy={f.busy} />
    </form>
  );
}

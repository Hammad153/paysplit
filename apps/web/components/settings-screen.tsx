'use client';
import { changePasswordSchema, formatNaira, profileSchema, SUPPORT_CATEGORIES, supportRequestSchema, type SupportCategory } from '@paysplit/contracts';
import clsx from 'clsx';
import { ChevronRight, Copy, Download } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { api, errorMessage, fetcher } from '@/lib/api';
import { useMe } from '@/lib/session';
import type { Wallet } from '@/lib/types';
import { useForm } from '@/lib/use-form';
import { WALLET_TONE, walletIcon } from '@/lib/wallet-tone';
import { useConfirm, useToast } from './feedback';
import { PasswordInput } from './ui';
import { UserAvatar } from './user-avatar';

/** Board Profile & Setting: web 6187:45479; phone 6385:15867 + Account Details 6389:17534, Notification 6389:16794, Change Password 6389:17022, Devices 6389:17105. */
const TZ = 'Africa/Lagos';
const naira = (k: number) => formatNaira(k).replace(/\.00$/, '');
const field = 'h-[60px] w-full rounded-[12px] border border-[#d0d5dd] bg-white px-[14px] text-[16px] text-[#101828] outline-none placeholder:text-[#667085] focus:border-[#33a7f5] read-only:bg-[#f9fafb] read-only:text-[#667085]';
const lbl = 'mb-[8px] block text-[14px] font-medium text-[#344054]';
const ord = (d: number) => `${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`;
const accountId = (id: string) => `USER${id.replace(/-/g, '').slice(0, 7).toUpperCase()}`;

function useCopy() {
  const toast = useToast();
  return (text: string, what: string) => navigator.clipboard.writeText(text).then(() => toast('ok', `${what} copied`), () => toast('bad', 'Could not copy. Select the text instead.'));
}

function Avatar({ size = 76 }: { size?: number }) {
  const { me } = useMe();
  return <UserAvatar me={me} size={size} className="border-[3px] border-white shadow" />;
}

function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} className={clsx('relative h-[24px] w-[41px] shrink-0 rounded-full transition-colors disabled:opacity-40', on ? 'bg-[#33a7f5]' : 'bg-[#e4e4e4]')}>
      <span className={clsx('absolute top-[2px] size-[20px] rounded-full bg-white shadow transition-all', on ? 'left-[19px]' : 'left-[2px]')} />
    </button>
  );
}

// ---------------- shared forms ----------------

function ProfileForm({ compact }: { compact?: boolean }) {
  const { me, refresh } = useMe();
  const toast = useToast();
  const f = useForm(profileSchema);
  const [v, setV] = useState({ phone: me.phoneNumber ?? '', employer: me.employerName ?? '', salary: me.monthlySalaryKobo != null ? String(me.monthlySalaryKobo / 100) : '', day: String(me.expectedSalaryDay ?? ''), password: '' });
  const phoneChanging = Boolean(me.phoneNumber) && v.phone.trim() !== (me.phoneNumber ?? '');
  const err = (k: string) => f.fieldErrors[k] && <p className="mt-[6px] text-[14px] text-[#d92d20]">{f.fieldErrors[k]}</p>;
  const box = compact ? 'flex flex-col gap-[16px]' : 'rounded-[20px] border border-[#e4e4e4] bg-white p-[14px]';

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const salary = v.salary.trim() ? Math.round(Number(v.salary.replace(/,/g, '')) * 100) : null;
    const ok = await f.submit(
      { phoneNumber: v.phone.trim() || undefined, employerName: v.employer.trim() || null, monthlySalaryKobo: salary, expectedSalaryDay: v.day ? Number(v.day) : undefined, currentPassword: phoneChanging ? v.password : undefined },
      (d) => api('/me/profile', { method: 'PATCH', body: d }),
    );
    if (ok !== undefined) {
      toast('ok', 'Profile saved');
      refresh();
    }
  }

  return (
    <form noValidate onSubmit={save} className="flex flex-col gap-[16px]">
      {f.error && <p role="alert" className="rounded-[12px] border border-[#fda29b] bg-[#fef3f2] px-[14px] py-[10px] text-[14px] text-[#b42318]">{f.error}</p>}
      {!compact && <h2 className="px-[16px] text-[18px] text-[#171918]">Personal details</h2>}
      <div className={box}>
        <div className="grid gap-[16px] md:grid-cols-2">
          <div>
            <label className={lbl} htmlFor="p-first">First name</label>
            <input id="p-first" className={field} readOnly value={me.firstName} placeholder="First name" />
          </div>
          <div>
            <label className={lbl} htmlFor="p-last">Last name</label>
            <input id="p-last" className={field} readOnly value={me.lastName} placeholder="Last name" />
          </div>
          <div>
            <label className={lbl} htmlFor="p-email">Email address</label>
            <input id="p-email" className={field} readOnly value={me.email} placeholder="Email" />
          </div>
          <div>
            <label className={lbl} htmlFor="p-phone">Phone Number</label>
            <div className="flex">
              <span className="flex h-[60px] items-center rounded-l-[12px] border border-r-0 border-[#d0d5dd] px-[14px] text-[16px] text-[#101828]">+234</span>
              <input id="p-phone" className={clsx(field, 'rounded-l-none')} inputMode="tel" maxLength={16} placeholder="0803 000 0000" value={v.phone} onChange={(e) => (setV({ ...v, phone: e.target.value }), f.clearField('phoneNumber'))} aria-invalid={!!f.fieldErrors.phoneNumber} />
            </div>
            {err('phoneNumber')}
          </div>
          {phoneChanging && (
            <div className="md:col-span-2">
              <PasswordInput label="Current password" placeholder="Required to change your phone number" autoComplete="current-password" value={v.password} onChange={(e) => (setV({ ...v, password: e.target.value }), f.clearField('currentPassword'))} error={f.fieldErrors.currentPassword} />
              <p className="mt-[6px] text-[12px] text-[#667085]">Your phone number is used to verify it is you, so changing it needs your password. The change is recorded in your account activity.</p>
            </div>
          )}
        </div>
        <p className="mt-[10px] text-[12px] text-[#667085]">Your name and email come from sign-up and identity checks, so they cannot be changed here.</p>
      </div>
      {!compact && <h2 className="px-[16px] text-[18px] text-[#171918]">Salary Income Source</h2>}
      <div className={box}>
        <div className="grid gap-[16px] md:grid-cols-2">
          <div className="md:col-span-2">
            <label className={lbl} htmlFor="p-emp">Employer</label>
            <input id="p-emp" className={field} maxLength={120} placeholder="e.g Talent Nation" value={v.employer} onChange={(e) => (setV({ ...v, employer: e.target.value }), f.clearField('employerName'))} aria-invalid={!!f.fieldErrors.employerName} />
            {err('employerName')}
          </div>
          <div>
            <label className={lbl} htmlFor="p-sal">Monthly Salary Amount</label>
            <div className="flex">
              <span className="flex h-[60px] items-center rounded-l-[12px] border border-r-0 border-[#d0d5dd] px-[14px] text-[16px] text-[#101828]">NGN</span>
              <input id="p-sal" className={clsx(field, 'rounded-l-none tabular-nums')} inputMode="decimal" maxLength={14} placeholder="₦850,000" value={v.salary} onChange={(e) => (setV({ ...v, salary: e.target.value.replace(/[^\d.,]/g, '') }), f.clearField('monthlySalaryKobo'))} aria-invalid={!!f.fieldErrors.monthlySalaryKobo} />
            </div>
            {err('monthlySalaryKobo')}
          </div>
          <div>
            <label className={lbl} htmlFor="p-day">Expected Payday Day of Month</label>
            <select id="p-day" className={field} value={v.day} onChange={(e) => setV({ ...v, day: e.target.value })}>
              <option value="">Not set</option>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{ord(d)}</option>)}
            </select>
            {err('expectedSalaryDay')}
            <p className="mt-[6px] text-[12px] text-[#667085]">This only sets when PaySplit expects your salary. A payment that arrives on another day is still split.</p>
          </div>
        </div>
        <div className="mt-[16px] flex md:justify-end">
          <button type="submit" disabled={f.busy} className="h-[48px] w-full rounded-[12px] bg-[#33a7f5] px-[20px] text-[16px] text-white disabled:opacity-60 md:w-auto">
            {f.busy ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </div>
    </form>
  );
}

/** Email is the only channel PaySplit sends today; push and SMS are on the board but not built, so their switches are off and say so. */
function useEmailToggle() {
  const { me, refresh } = useMe();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return {
    on: me.emailNotifications,
    prefs: me.notificationPrefs ?? {},
    busy,
    async setPref(kind: string, v: boolean) {
      setBusy(true);
      try {
        await api('/me/profile', { method: 'PATCH', body: { notificationPrefs: { [kind]: v } } });
        refresh();
      } catch (e) {
        toast('bad', errorMessage(e));
      } finally {
        setBusy(false);
      }
    },
    async set(v: boolean) {
      setBusy(true);
      try {
        await api('/me/profile', { method: 'PATCH', body: { emailNotifications: v } });
        toast('ok', v ? 'Email notifications on' : 'Email notifications off. Security emails still send.');
        refresh();
      } catch (e) {
        toast('bad', errorMessage(e));
      } finally {
        setBusy(false);
      }
    },
  };
}

const OPTIONAL_EMAILS: [string, string][] = [
  ['SALARY_RECEIVED', 'Salary received'],
  ['SPLIT_COMPLETED', 'Split completed'],
  ['DISBURSEMENT_RECEIPT', 'Receipt for each successful transfer'],
  ['TRANSFER_RETRYING', 'A transfer is being retried'],
  ['INSUFFICIENT_FUNDS', 'A rule was skipped for insufficient funds'],
  ['UPCOMING_SPLIT', 'Upcoming salary reminders'],
  ['MONTHLY_SUMMARY', 'Monthly split summary'],
];

function NotificationsWeb() {
  const email = useEmailToggle();
  const [tab, setTab] = useState<'push' | 'sms' | 'email'>('email');
  return (
    <>
      <h2 className="px-[16px] text-[18px] text-[#171918]">Notifications</h2>
      <div className="rounded-[20px] border border-[#e4e4e4] bg-white p-[14px]">
        <div role="tablist" className="inline-flex rounded-[10px] bg-[#f9f9f9] p-[4px]">
          {(
            [
              ['push', 'Push Notifications'],
              ['sms', 'SMS Alerts'],
              ['email', 'Email Notifications'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={clsx('h-[36px] rounded-[8px] px-[12px] text-[14px]', tab === k ? 'bg-[#eaf6ff] text-[#33a7f5]' : 'text-[#7c7c7c]')}>
              {l}
            </button>
          ))}
        </div>
        <div className="mt-[20px] flex flex-col gap-[20px] text-[16px] text-[#171918]">
          {tab === 'email' ? (
            <>
              <p className="flex items-center justify-between gap-[12px]">
                Optional emails <Toggle on={email.on} disabled={email.busy} onChange={email.set} label="Email notifications" />
              </p>
              <div role="group" aria-label="Email categories" className="flex flex-col gap-[14px] border-l-2 border-[#e4e4e4] pl-[14px] text-[15px]">
                {OPTIONAL_EMAILS.map(([kind, label]) => (
                  <p key={kind} className="flex items-center justify-between gap-[12px]">
                    {label} <Toggle on={email.on && email.prefs[kind] !== false} disabled={email.busy || !email.on} onChange={(v) => email.setPref(kind, v)} label={label} />
                  </p>
                ))}
              </div>
              <p className="flex items-center justify-between gap-[12px] text-[#555653]">
                Verification results, sign-in alerts, failed transfers and account notices <Toggle on disabled onChange={() => undefined} label="These emails always send" />
              </p>
            </>
          ) : (
            <p className="text-[14px] text-[#555653]">{tab === 'push' ? 'Push notifications' : 'SMS alerts'} are not available yet. We will email you about your salary and splits in the meantime.</p>
          )}
        </div>
      </div>
    </>
  );
}

function PasswordForm({ onDone }: { onDone?: () => void }) {
  const toast = useToast();
  const f = useForm(changePasswordSchema);
  const [v, setV] = useState({ currentPassword: '', newPassword: '' });
  return (
    <form
      noValidate
      className="flex flex-col gap-[16px]"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await f.submit(v, (d) => api('/auth/change-password', { method: 'POST', body: d }));
        if (ok !== undefined) {
          toast('ok', 'Password changed. Other devices were signed out.');
          setV({ currentPassword: '', newPassword: '' });
          onDone?.();
        }
      }}
    >
      {f.error && <p role="alert" className="rounded-[12px] border border-[#fda29b] bg-[#fef3f2] px-[14px] py-[10px] text-[14px] text-[#b42318]">{f.error}</p>}
      <PasswordInput label="Current password" placeholder="Your current password" autoComplete="current-password" value={v.currentPassword} onChange={(e) => setV({ ...v, currentPassword: e.target.value })} error={f.fieldErrors.currentPassword} />
      <PasswordInput label="New password" placeholder="At least 8 characters" autoComplete="new-password" value={v.newPassword} onChange={(e) => setV({ ...v, newPassword: e.target.value })} error={f.fieldErrors.newPassword} />
      <button type="submit" disabled={f.busy} className="h-[56px] rounded-[12px] bg-[#33a7f5] text-[16px] text-white disabled:opacity-60">
        {f.busy ? 'Saving…' : 'Change password'}
      </button>
    </form>
  );
}

type Device = { id: string; device: string; signedInAt: string; current: boolean };
function Devices() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, error, mutate } = useSWR<Device[]>('/auth/sessions', fetcher);
  const when = (iso: string) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso));
  async function out(d?: Device) {
    const ok = await confirm(d ? { title: 'Sign out this device?', body: 'It will need to sign in again.', fields: [{ label: 'Device', value: d.device }], confirmLabel: 'Sign out device', danger: true } : { title: 'Sign out all other devices?', body: 'Every device except this one will need to sign in again.', confirmLabel: 'Sign out others', danger: true });
    if (!ok) return;
    try {
      if (d) await api(`/auth/sessions/${d.id}/revoke`, { method: 'POST' });
      else await api('/auth/sessions/revoke-others', { method: 'POST' });
      toast('ok', d ? 'Device signed out' : 'Other devices signed out');
      mutate();
    } catch (e) {
      toast('bad', errorMessage(e));
    }
  }
  if (error)
    return (
      <p className="text-[14px]">
        {errorMessage(error)}{' '}
        <button className="underline" onClick={() => mutate()}>
          Try again
        </button>
      </p>
    );
  if (!data) return <div className="skeleton h-[140px] rounded-[16px]" aria-busy />;
  return (
    <div className="flex flex-col gap-[16px]">
      {data.map((d, i) => (
        <div key={d.id} className="rounded-[16px] bg-white p-[12px] md:border md:border-[#e4e4e4]">
          <div className="flex items-center justify-between">
            <span className="flex size-[20px] items-center justify-center rounded-full bg-black text-[11px] text-white">{i + 1}</span>
            {d.current ? (
              <span className="flex items-center gap-[4px] rounded-full bg-[#2fbf50] px-[8px] py-[2px] text-[11px] text-white">
                <span className="size-[6px] rounded-full bg-white" /> This device
              </span>
            ) : (
              <button aria-label={`Sign out ${d.device}`} onClick={() => out(d)} className="flex size-[44px] items-center justify-center">
                <Image src="/figma/r-trash.svg" alt="" width={22} height={22} />
              </button>
            )}
          </div>
          <p className="mt-[8px] text-[16px] font-medium text-[#171918]">{d.device}</p>
          <p className="mt-[4px] text-[13px] italic text-[#555653]">Signed in {when(d.signedInAt)}</p>
        </div>
      ))}
      {data.length > 1 && (
        <button onClick={() => out()} className="flex h-[48px] items-center justify-center gap-[8px] rounded-[10px] bg-[#f7e4e4] text-[14px] text-[#e53935]">
          <Image src="/figma/r-trash.svg" alt="" width={16} height={16} /> Log Out All Other Devices
        </button>
      )}
    </div>
  );
}

function AccountCard() {
  const { me } = useMe();
  const copy = useCopy();
  const a = me.collectionAccount;
  return (
    <div className="rounded-[16px] bg-white p-[14px] md:border md:border-[#e4e4e4]">
      {a?.accountNumber ? (
        <>
          <p className="flex items-start justify-between text-[13px] text-[#7c7c7c]">
            Account Number:
            <button aria-label="Copy account number" onClick={() => copy(a.accountNumber!, 'Account number')} className="-m-[10px] flex size-[44px] items-center justify-center text-black">
              <Copy className="size-[20px]" />
            </button>
          </p>
          <p className="text-[36px] font-medium tracking-wide text-black tabular-nums">{a.accountNumber}</p>
          <p className="mt-[14px] text-[13px] text-[#7c7c7c]">Account Name:</p>
          <p className="text-[16px] text-black">{a.accountName}</p>
          <p className="mt-[12px] text-[13px] text-[#7c7c7c]">Bank Name:</p>
          <p className="text-[16px] text-black">{a.bankName}</p>
        </>
      ) : (
        <p className="text-[14px] text-[#555653]">
          {a?.status === 'FAILED' ? 'Your salary account could not be opened. ' : 'Your salary account number appears here once onboarding is complete. '}
          <Link href="/onboarding" className="text-[#33a7f5] underline">
            {a?.status === 'FAILED' ? 'Try again' : 'Complete onboarding'}
          </Link>
        </p>
      )}
    </div>
  );
}

// ---------------- web ----------------

const SUPPORT_TOPICS: Record<SupportCategory, string> = {
  ONBOARDING: 'Signing up or verification',
  SALARY_PAYMENTS: 'Salary payments',
  RULES: 'Split rules',
  TRANSFERS: 'Transfers to beneficiaries',
  OTHER: 'Something else',
};

function SupportModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const f = useForm(supportRequestSchema);
  const [v, setV] = useState<{ category: SupportCategory | ''; message: string }>({ category: '', message: '' });
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-[12px]" role="dialog" aria-modal aria-label="Contact support" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        noValidate
        className="flex w-full max-w-[480px] flex-col gap-[16px] rounded-[20px] bg-white p-[24px]"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await f.submit({ category: v.category || undefined, message: v.message }, (d) => api('/support/requests', { method: 'POST', body: d }));
          if (ok !== undefined) {
            toast('ok', 'Message sent. Our support team will reply by email.');
            onClose();
          }
        }}
      >
        <div>
          <h2 className="text-[20px] font-medium text-[#171918]">Contact support</h2>
          <p className="text-[14px] text-[#7c7c7c]">We reply by email to the address on your account. Never include your password or full BVN/NIN.</p>
        </div>
        {f.error && <p role="alert" className="rounded-[12px] border border-[#fda29b] bg-[#fef3f2] px-[14px] py-[10px] text-[14px] text-[#b42318]">{f.error}</p>}
        <div>
          <label className={lbl} htmlFor="support-topic">What is it about?</label>
          <select id="support-topic" value={v.category} onChange={(e) => (setV({ ...v, category: e.target.value as SupportCategory }), f.clearField('category'))} className="h-[60px] w-full rounded-[12px] border border-[#d0d5dd] bg-white px-[14px] text-[16px] text-[#101828] outline-none focus:border-[#33a7f5]" aria-invalid={Boolean(f.fieldErrors.category)}>
            <option value="" disabled>Choose a topic</option>
            {SUPPORT_CATEGORIES.map((c) => <option key={c} value={c}>{SUPPORT_TOPICS[c]}</option>)}
          </select>
          {f.fieldErrors.category && <p className="mt-[6px] text-[14px] text-[#d92d20]">Choose a topic</p>}
        </div>
        <div>
          <label className={lbl} htmlFor="support-message">Message</label>
          <textarea id="support-message" rows={5} maxLength={2000} placeholder="Tell us what happened and when" value={v.message} onChange={(e) => (setV({ ...v, message: e.target.value }), f.clearField('message'))}
            className="w-full rounded-[12px] border border-[#d0d5dd] bg-white px-[14px] py-[12px] text-[16px] text-[#101828] outline-none placeholder:text-[#667085] focus:border-[#33a7f5]" aria-invalid={Boolean(f.fieldErrors.message)} />
          {f.fieldErrors.message && <p className="mt-[6px] text-[14px] text-[#d92d20]">{f.fieldErrors.message}</p>}
        </div>
        <div className="grid grid-cols-2 gap-[12px]">
          <button type="button" onClick={onClose} className="h-[48px] rounded-[12px] border border-[#d0d5dd] text-[16px] text-[#344054]">Cancel</button>
          <button type="submit" disabled={f.busy} className="h-[48px] rounded-[12px] bg-[#33a7f5] text-[16px] text-white disabled:opacity-60">{f.busy ? 'Sending…' : 'Send'}</button>
        </div>
      </form>
    </div>
  );
}

function PasswordModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-[12px]" role="dialog" aria-modal aria-label="Change password" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-[440px] rounded-[20px] bg-white p-[24px]">
        <h2 className="mb-[16px] text-[20px] font-medium text-[#171918]">Change password</h2>
        <PasswordForm onDone={onClose} />
        <button onClick={onClose} className="mt-[12px] h-[48px] w-full rounded-[12px] border border-[#d0d5dd] text-[16px] text-[#344054]">
          Cancel
        </button>
      </div>
    </div>
  );
}

function Web() {
  const { me } = useMe();
  const copy = useCopy();
  const [pw, setPw] = useState(false);
  const [help, setHelp] = useState(false);
  const { data: wallets } = useSWR<Wallet[]>('/wallets', fetcher);
  const since = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'long', year: 'numeric' }).format(new Date(me.memberSince));
  const panel = 'flex flex-col gap-[10px] rounded-[24px] border border-[#e4e4e4] bg-[#f9f9f9] p-[8px]';
  return (
    <div>
      <div className="flex flex-col gap-[8px] px-[12px] py-[20px] md:px-[36px]">
        <h1 className="font-[Arimo,sans-serif] text-[24px] leading-[32px] text-black">Profile &amp; Setting</h1>
        <p className="flex gap-[8px] text-[14px]">
          <Link href="/dashboard" className="font-medium text-[#33a7f5]">Dashboard</Link>
          <span className="text-[#bec2cc]">/</span>
          <span className="text-[#727a90]">Profile &amp; Setting</span>
        </p>
      </div>
      <div className="mx-[12px] mb-[20px] grid gap-[16px] rounded-[24px] border border-[#e4e4e4] bg-white p-[8px] md:mx-[20px] md:rounded-[32px] md:p-[16px] lg:grid-cols-[420px_1fr]">
        <div className="flex flex-col gap-[30px]">
          <div className="rounded-[20px] px-[20px] py-[20px]" style={{ background: 'linear-gradient(180deg,#eaf6ff,rgba(234,246,255,0))' }}>
            <div className="flex items-center gap-[20px] border-b border-[#e4e4e4] pb-[24px]">
              <Avatar />
              <div>
                <p className="text-[22px] text-[#171918] md:text-[28px]">{me.firstName} {me.lastName}</p>
                <p className="text-[14px] text-[#7c7c7c]">{me.kycStatus === 'APPROVED' ? 'Verified' : 'Not verified yet'}</p>
              </div>
            </div>
            <p className="mt-[20px] flex items-center justify-between text-[14px] text-[#7c7c7c]">
              Account ID:
              <span className="flex items-center gap-[4px] text-[16px] text-[#171918]">
                {accountId(me.id)}
                <button aria-label="Copy account ID" onClick={() => copy(accountId(me.id), 'Account ID')} className="flex size-[36px] items-center justify-center">
                  <Copy className="size-[18px]" />
                </button>
              </span>
            </p>
            <p className="mt-[8px] flex justify-between text-[14px] text-[#7c7c7c]">
              Member since: <span className="text-[16px] text-[#171918]">{since}</span>
            </p>
          </div>
          <section className={panel}>
            <h2 className="px-[20px] pt-[12px] text-[18px] text-[#171918]">Account Details</h2>
            <AccountCard />
            <h2 className="px-[20px] pt-[12px] text-[18px] text-[#171918]">Wallets</h2>
            {!wallets ? (
              <div className="skeleton h-[70px] rounded-[16px]" />
            ) : wallets.length ? (
              wallets.map((w) => {
                const t = WALLET_TONE[w.color ?? 'GREEN'];
                return (
                  <Link key={w.id} href={`/destinations/wallets/${w.id}`} className="flex h-[71px] items-center gap-[10px] rounded-[16px] px-[16px]" style={{ background: `linear-gradient(180deg, ${t.soft}, #fff)` }}>
                    <span className="flex size-[40px] items-center justify-center rounded-[6px]" style={{ background: t.tile }}>
                      <Image src={walletIcon(w.category)} alt="" width={24} height={24} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium text-[#171918]">{w.name}</span>
                      <span className="block text-[12px] text-[#555653]">{w.category.charAt(0) + w.category.slice(1).toLowerCase()}</span>
                    </span>
                    <span className="text-[18px] text-[#171918] tabular-nums">{naira(w.balanceKobo)}</span>
                    <ChevronRight className="size-[20px]" />
                  </Link>
                );
              })
            ) : (
              <p className="px-[20px] text-[14px] text-[#555653]">
                No wallets yet. <Link href="/destinations?new=wallet" className="text-[#33a7f5] underline">Create one</Link>
              </p>
            )}
            <h2 className="px-[20px] pt-[12px] text-[18px] text-[#171918]">Here to help</h2>
            <div className="flex flex-col gap-[12px] rounded-[16px] border border-[#e4e4e4] bg-white p-[14px] text-[14px] text-[#7c7c7c]">
              Questions about your account? Send our support team a message and we will reply by email.
              <button onClick={() => setHelp(true)} className="h-[44px] w-full rounded-[10px] border border-[#33a7f5] text-[14px] text-[#33a7f5]">
                Contact support
              </button>
            </div>
          </section>
        </div>
        <section className={panel}>
          <div className="pt-[12px]">
            <ProfileForm />
          </div>
          <NotificationsWeb />
          <h2 className="px-[16px] text-[18px] text-[#171918]">Security</h2>
          <div className="flex flex-wrap items-center justify-between gap-[12px] rounded-[20px] border border-[#e4e4e4] bg-white p-[14px]">
            <span>
              <span className="block text-[16px] text-[#171918]">Password</span>
              <span className="block text-[14px] text-[#7c7c7c]">Changing it signs out your other devices.</span>
            </span>
            <button onClick={() => setPw(true)} className="h-[44px] rounded-[10px] border border-[#33a7f5] px-[22px] text-[14px] text-[#33a7f5]">
              Change password
            </button>
          </div>
          <div className="rounded-[20px] border border-[#e4e4e4] bg-white p-[14px]">
            <p className="mb-[12px] text-[16px] text-[#171918]">Signed-in devices</p>
            <Devices />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-[12px] rounded-[20px] border border-[#e4e4e4] bg-white p-[14px]">
            <span>
              <span className="block text-[16px] text-[#171918]">Your data</span>
              <span className="block text-[14px] text-[#7c7c7c]">Download everything PaySplit holds about you.</span>
            </span>
            <a href="/api/me/export" className="flex h-[40px] items-center gap-[8px] rounded-[10px] border border-[#e4e4e4] px-[16px] text-[14px]">
              <Download className="size-[16px]" /> Download
            </a>
          </div>
        </section>
      </div>
      {pw && <PasswordModal onClose={() => setPw(false)} />}
      {help && <SupportModal onClose={() => setHelp(false)} />}
    </div>
  );
}




export function SettingsScreen() {
  return (
    <>
      <Web />
    </>
  );
}

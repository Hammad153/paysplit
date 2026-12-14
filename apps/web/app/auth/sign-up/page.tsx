'use client';
import { registerSchema } from '@paysplit/contracts';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AuthField } from '@/components/auth/field';
import { AuthModal, PrimaryButton, SwitchLine } from '@/components/auth/modal';
import { api } from '@/lib/api';
import { useForm } from '@/lib/use-form';

/** Figma "Modal" 6016:25789 — Create an account. Password and confirmation are collected here (FR-01). */
export default function Page() {
  const router = useRouter();
  const f = useForm(registerSchema);
  const [v, setV] = useState({ firstName: '', lastName: '', email: '', password: '', confirmPassword: '' });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => (setV({ ...v, [k]: e.target.value }), f.clearField(k));

  return (
    <AuthModal
      title="Open your PaySplit account"
      sub="Minimum 8 characters, with at least one letter and one number"
      error={f.error}
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await f.submit(v, (d) => api<{ email: string }>('/auth/register', { method: 'POST', body: d }));
        if (ok) router.push(`/auth/verify?email=${encodeURIComponent(ok.email)}`);
      }}
      actions={
        <>
          <PrimaryButton busy={f.busy}>Continue</PrimaryButton>
          <SwitchLine text="Already registered? " link="Log in" href="/auth/sign-in" />
        </>
      }
    >
      <div className="flex w-full flex-col items-start gap-[16px]">
        <div className="grid w-full grid-cols-1 items-start gap-[16px] sm:grid-cols-2 [&>*]:min-w-0">
          <AuthField label="First Name" placeholder="e.g. Chinedu" autoComplete="given-name" maxLength={120} value={v.firstName} onChange={set('firstName')} error={f.fieldErrors.firstName} />
          <AuthField label="Last Name" placeholder="e.g. Okafor" autoComplete="family-name" maxLength={120} value={v.lastName} onChange={set('lastName')} error={f.fieldErrors.lastName} />
        </div>
        <AuthField label="Email Address" type="email" inputMode="email" placeholder="you@company.com" autoComplete="email" maxLength={254} value={v.email} onChange={set('email')} error={f.fieldErrors.email} />
        <AuthField label="Password" password placeholder="Create a password" autoComplete="new-password" maxLength={128} value={v.password} onChange={set('password')} error={f.fieldErrors.password} />
        <AuthField label="Confirm password" password placeholder="Re-enter password" autoComplete="new-password" maxLength={128} value={v.confirmPassword} onChange={set('confirmPassword')} error={f.fieldErrors.confirmPassword} />
      </div>
    </AuthModal>
  );
}

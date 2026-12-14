'use client';
import { resetPasswordSchema } from '@paysplit/contracts';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { CodeInput } from '@/components/auth/code-input';
import { AuthField } from '@/components/auth/field';
import { AuthModal, PrimaryButton } from '@/components/auth/modal';
import { api } from '@/lib/api';
import { useForm } from '@/lib/use-form';

/** NOT ON THE WEB BOARD: the phone board has "Reset Password" (6565:9532). Built from the board's modal parts. */
function Reset() {
  const router = useRouter();
  const params = useSearchParams();
  const f = useForm(resetPasswordSchema);
  const known = params.get('email');
  const [v, setV] = useState({ email: known ?? '', code: '', password: '', confirmPassword: '' });
  const [done, setDone] = useState(false);

  if (done)
    return (
      <AuthModal title="Password updated" sub="Your new password is active. You can sign in now." actions={<PrimaryButton type="button" onClick={() => router.replace('/auth/sign-in')}>Go to sign in</PrimaryButton>} />
    );

  return (
    <AuthModal
      title="Choose a new password"
      sub={known ? `Enter the 6-digit code sent to ${known} along with your new password` : 'Enter your email, reset code, and new password'}
      error={f.error}
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await f.submit(v, (d) => api('/auth/reset-password', { method: 'POST', body: d }));
        if (ok !== undefined) setDone(true);
      }}
      actions={<PrimaryButton busy={f.busy}>Update password</PrimaryButton>}
    >
      <div className="flex w-full flex-col items-start gap-[16px]">
        {!known && <AuthField label="Email Address" type="email" inputMode="email" placeholder="you@company.com" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} error={f.fieldErrors.email} />}
        <CodeInput value={v.code} onChange={(code) => (setV({ ...v, code }), f.clearField('code'))} error={f.fieldErrors.code} />
        <AuthField label="New password" password placeholder="Enter new password" autoComplete="new-password" maxLength={128} value={v.password} onChange={(e) => (setV({ ...v, password: e.target.value }), f.clearField('password'))} error={f.fieldErrors.password} />
        <AuthField label="Confirm password" password placeholder="Re-enter password" autoComplete="new-password" maxLength={128} value={v.confirmPassword} onChange={(e) => (setV({ ...v, confirmPassword: e.target.value }), f.clearField('confirmPassword'))} error={f.fieldErrors.confirmPassword} />
      </div>
    </AuthModal>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Reset />
    </Suspense>
  );
}

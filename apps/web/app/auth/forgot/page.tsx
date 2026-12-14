'use client';
import { forgotPasswordSchema } from '@paysplit/contracts';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AuthField } from '@/components/auth/field';
import { AuthModal, PrimaryButton, SwitchLine } from '@/components/auth/modal';
import { api } from '@/lib/api';
import { useForm } from '@/lib/use-form';

/**
 * NOT ON THE WEB BOARD: the phone board has "Forgot Password" (6565:9296). The web version uses the
 * board's modal, input and button. Same answer whether or not the email exists.
 */
function Forgot() {
  const router = useRouter();
  const params = useSearchParams();
  const f = useForm(forgotPasswordSchema);
  const [email, setEmail] = useState(params.get('email') ?? '');
  return (
    <AuthModal
      title="Recover your password"
      sub="Provide your account email to receive a 6-digit password reset code"
      error={f.error}
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await f.submit({ email }, (d) => api('/auth/forgot-password', { method: 'POST', body: d }));
        if (ok !== undefined) router.push(`/auth/reset?email=${encodeURIComponent(email.trim().toLowerCase())}`);
      }}
      actions={
        <>
          <PrimaryButton busy={f.busy}>Send reset code</PrimaryButton>
          <SwitchLine text="Remembered it?" link="Back to sign in" href="/auth/sign-in" />
        </>
      }
    >
      <AuthField label="Email Address" type="email" inputMode="email" placeholder="you@company.com" autoComplete="email" maxLength={254} value={email} onChange={(e) => (setEmail(e.target.value), f.clearField('email'))} error={f.fieldErrors.email} />
    </AuthModal>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Forgot />
    </Suspense>
  );
}

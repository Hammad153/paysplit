'use client';
import { verifyEmailSchema } from '@paysplit/contracts';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { CodeInput } from '@/components/auth/code-input';
import { AuthField } from '@/components/auth/field';
import { AuthModal, PrimaryButton } from '@/components/auth/modal';
import { api, errorMessage } from '@/lib/api';
import { useForm } from '@/lib/use-form';

/** Figma "Modal" 6016:26064 — Please check your email. */
function Verify() {
  const router = useRouter();
  const params = useSearchParams();
  const f = useForm(verifyEmailSchema);
  const known = params.get('email');
  const [email, setEmail] = useState(known ?? '');
  const [code, setCode] = useState('');
  const [resend, setResend] = useState<{ busy: boolean; note: string | null }>({ busy: false, note: null });

  return (
    <AuthModal
      title="Verify your inbox"
      sub={known ? `Enter the 6-digit code sent to ${known}` : 'Enter your email address and the 6-digit verification code'}
      error={f.error}
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await f.submit({ email, code }, (d) => api('/auth/verify-email', { method: 'POST', body: d }));
        if (ok !== undefined) router.replace('/auth/set-password');
      }}
    >
      <div className="flex w-full flex-col items-start gap-[16px] pb-[24px]">
        {!known && <AuthField label="Email Address" type="email" inputMode="email" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} error={f.fieldErrors.email} />}
        <div className="flex w-full flex-col items-center gap-[12px]">
          <CodeInput value={code} onChange={(c) => (setCode(c), f.clearField('code'))} error={f.fieldErrors.code} />
          <p className="w-full text-center text-[14px] leading-[20px] text-[#475467]" aria-live="polite">
            {resend.note ?? (
              <>
                No code yet?{' '}
                <button
                  type="button"
                  disabled={resend.busy || !email}
                  className="underline disabled:opacity-60"
                  onClick={async () => {
                    setResend({ busy: true, note: null });
                    try {
                      await api('/auth/resend-code', { method: 'POST', body: { email } });
                      setResend({ busy: false, note: 'If this email is pending verification, a fresh code has been dispatched.' });
                    } catch (err) {
                      setResend({ busy: false, note: errorMessage(err) });
                    }
                  }}
                >
                  {resend.busy ? 'Sending…' : 'Send a new code'}
                </button>
                .
              </>
            )}
          </p>
        </div>
        <PrimaryButton busy={f.busy}>Verify & continue</PrimaryButton>
      </div>
    </AuthModal>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Verify />
    </Suspense>
  );
}

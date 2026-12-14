'use client';
import { loginSchema } from '@paysplit/contracts';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AuthField } from '@/components/auth/field';
import { AuthModal, PrimaryButton, SwitchLine } from '@/components/auth/modal';
import { api, ApiError } from '@/lib/api';
import { useForm } from '@/lib/use-form';

/** Only allow same-site relative return paths. */
// Local paths only: browsers treat "/\host" like "//host", so backslashes and control characters are refused too.
const safeNext = (n: string | null) => (n && /^\/(?![/\\])[^\\\u0000-\u001f]*$/.test(n) ? n : '/dashboard');

/** Figma "Modal" 6016:25416 — Welcome back! */
function SignIn() {
  const router = useRouter();
  const params = useSearchParams();
  const f = useForm(loginSchema);
  const [v, setV] = useState({ email: '', password: '', remember: false });

  return (
    <AuthModal
      title="Sign in to PaySplit"
      sub="Enter your email and password to access your workspace"
      error={f.error}
      onSubmit={async (e) => {
        e.preventDefault();
        let unverified = false;
        const ok = await f.submit(v, async (d) => {
          try {
            return await api('/auth/login', { method: 'POST', body: d });
          } catch (err) {
            if (err instanceof ApiError && err.code === 'EMAIL_NOT_VERIFIED') unverified = true;
            throw err;
          }
        });
        if (unverified) router.push(`/auth/verify?email=${encodeURIComponent(v.email)}`);
        else if (ok !== undefined) window.location.href = safeNext(params.get('next'));
      }}
      actions={
        <>
          <PrimaryButton busy={f.busy}>Log in</PrimaryButton>
          <SwitchLine text="New to PaySplit?" link="Create an account" href="/auth/sign-up" />
        </>
      }
    >
      <div className="flex w-full flex-col items-center gap-[20px]">
        <div className="flex w-full flex-col items-start gap-[16px]">
          <AuthField label="Email Address" type="email" inputMode="email" placeholder="you@company.com" autoComplete="email" maxLength={254} value={v.email} onChange={(e) => (setV({ ...v, email: e.target.value }), f.clearField('email'))} error={f.fieldErrors.email} />
          <AuthField label="Password" password placeholder="Enter password" autoComplete="current-password" maxLength={128} value={v.password} onChange={(e) => (setV({ ...v, password: e.target.value }), f.clearField('password'))} error={f.fieldErrors.password} />
        </div>
        <div className="flex w-full items-center">
          <label className="flex flex-1 cursor-pointer items-start gap-[8px]">
            <span className="flex items-center justify-center pt-[2px]">
              <input type="checkbox" checked={v.remember} onChange={(e) => setV({ ...v, remember: e.target.checked })} className="size-[16px] cursor-pointer rounded-[4px] border border-[#d0d5dd] accent-[#33a7f5]" />
            </span>
            <span className="text-[14px] font-medium leading-[20px] text-[#344054]">Keep me signed in for 30 days</span>
          </label>
          <button type="button" onClick={() => router.push(`/auth/forgot${v.email ? `?email=${encodeURIComponent(v.email)}` : ''}`)} className="text-[14px] font-medium leading-[20px] text-[#33a7f5]">
            Reset password
          </button>
        </div>
      </div>
    </AuthModal>
  );
}

export default function Page() {
  return (
    <Suspense>
      <SignIn />
    </Suspense>
  );
}

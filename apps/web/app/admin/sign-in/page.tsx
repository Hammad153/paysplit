'use client';
import { loginSchema } from '@paysplit/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { Logo } from '@/components/logo';
import { Banner, Button, Input, PasswordInput } from '@/components/ui';
import { api } from '@/lib/api';
import { useForm } from '@/lib/use-form';

export default function AdminSignIn() {
  const f = useForm(loginSchema);
  const [v, setV] = useState({ email: '', password: '' });
  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <form
        noValidate
        className="w-full max-w-sm space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await f.submit(v, (d) => api('/auth/login', { method: 'POST', body: d }));
          if (ok !== undefined) window.location.href = '/admin';
        }}
      >
        <Logo />
        <h1 className="text-xl font-semibold">Admin sign in</h1>
        {f.error && <Banner>{f.error}</Banner>}
        <Input label="Email" type="email" placeholder="admin@example.com" autoComplete="username" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} error={f.fieldErrors.email} />
        <PasswordInput label="Password" placeholder="Your password" autoComplete="current-password" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} error={f.fieldErrors.password} />
        <Button type="submit" block busy={f.busy}>
          Sign in
        </Button>
        {/* FR-29: admins reset their password through the same one-time-code flow as everyone else. */}
        <Link href="/auth/forgot" className="block py-2 text-center text-sm text-[#33a7f5] underline-offset-2 hover:underline">
          Forgot password?
        </Link>
      </form>
    </div>
  );
}

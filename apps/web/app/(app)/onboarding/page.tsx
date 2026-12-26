'use client';
import { kycIdentitySchema, profileSchema } from '@paysplit/contracts';
import clsx from 'clsx';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import useSWR from 'swr';
import { PrimaryButton } from '@/components/auth/modal';
import { RayBadge } from '@/components/ray-badge';
import { LoadError, Skeleton } from '@/components/ui';
import { api, errorMessage, fetcher } from '@/lib/api';
import { useMe } from '@/lib/session';
import { useForm } from '@/lib/use-form';

/**
 * Figma "KYC" frames: 6096:31261 Profile Basics, 6101:32131 Nigeria identity, 6517:12778 International ID,
 * 6412:10465 Biometric liveness, modal 6101:33210 Identity Approved. PRD FR-03, FR-04, FR-05.
 */
interface KycState {
  status: string;
  providerConfigured: boolean;
  sandboxMode: boolean;
  step: 'PROFILE' | 'IDENTITY' | 'LIVENESS' | 'DONE';
  check: { idType: string; idLast4: string; status: string; reason: string | null } | null;
}
type View = 'PROFILE' | 'IDENTITY' | 'LIVENESS';
const STEPS: { key: View; label: string }[] = [
  { key: 'PROFILE', label: 'Profile Basics' },
  { key: 'IDENTITY', label: 'Identity Verification' },
  { key: 'LIVENESS', label: 'Biometrics Liveness' },
];

export default function Onboarding() {
  const { refresh } = useMe();
  const router = useRouter();
  const { data: kyc, error, mutate } = useSWR<KycState>('/kyc', fetcher);
  const [view, setView] = useState<View | null>(null);
  const [approved, setApproved] = useState(false);

  if (error) return <Frame><LoadError message={errorMessage(error)} retry={() => mutate()} /></Frame>;
  if (!kyc) return <Frame><Skeleton className="h-[752px] rounded-[32px]" /></Frame>;

  const serverStep: View = kyc.step === 'DONE' ? 'LIVENESS' : kyc.step;
  const current = view ?? serverStep;
  const at = STEPS.findIndex((s) => s.key === current);
  // Previous only re-opens the profile form: a submitted identity check cannot be redone from here.
  const canGoBack = current === 'IDENTITY';
  const after = async () => {
    const next = await mutate();
    await refresh();
    setView(null);
    if (next?.status === 'APPROVED') setApproved(true);
  };

  return (
    <Frame>
      <div className="flex w-full flex-col gap-[16px] lg:flex-row lg:items-start">
        {/* Left: steps (Figma 6099:31909) */}
        <div className="flex w-full flex-col items-start gap-[50px] rounded-[20px] bg-gradient-to-b from-[#eaf6ff] to-[rgba(234,246,255,0)] p-[10px] lg:h-[752px] lg:w-[492px] lg:shrink-0">
          <div className="hidden h-[160px] w-full items-center justify-center lg:flex">
            <Image src="/figma/kyc-doc.png" alt="" width={144} height={144} className="mix-blend-luminosity" />
          </div>
          <ol className="flex w-full flex-row justify-around gap-[8px] sm:gap-[24px] px-0 lg:flex-col lg:items-center lg:px-[40px]" aria-label="Progress">
            {STEPS.map((s, i) => {
              const done = i < at || (kyc.step === 'DONE' && i <= at);
              const now = i === at && !done;
              return (
                <li key={s.key} aria-current={now ? 'step' : undefined} className={clsx('flex min-w-0 flex-1 flex-col items-center gap-[8px] lg:flex-none', !done && !now && (i === at + 1 ? 'opacity-50' : 'opacity-40'))}>
                  <Image src={done ? '/figma/tick-done.svg' : now ? '/figma/tick-bold.svg' : '/figma/tick-linear.svg'} alt="" width={27} height={27} className="size-[27.3px]" />
                  <span className={clsx('text-center text-[12px] leading-tight sm:text-[14px] lg:whitespace-nowrap lg:text-[20px]', done ? 'font-medium text-[rgba(0,0,0,0.43)]' : now ? 'font-medium text-[#33a7f5]' : 'text-black')}>{s.label}</span>
                </li>
              );
            })}
          </ol>
          <p className="hidden w-full justify-center text-center text-[16px] text-[#171918] lg:flex">
            <span className="max-w-[379px]">We’ll use this number for verification and messages about your account.</span>
          </p>
        </div>

        {/* Right: step card (Figma "Financial" 6096:31454) */}
        <div className="flex min-w-0 flex-1 flex-col items-start gap-[16px] rounded-[24px] border border-[#e4e4e4] bg-[#f9f9f9] p-[8px]">
          <div className="flex w-full items-center justify-between px-[20px] pt-[12px]">
            <button type="button" disabled={!canGoBack} onClick={() => setView('PROFILE')} className="flex min-h-[24px] items-center gap-[6px] text-[16px] text-[#121212] disabled:opacity-50">
              <Image src="/figma/arrow-left.svg" alt="" width={18} height={18} />
              Previous
            </button>
            <Link href="/dashboard" className="flex items-center gap-[6px] text-[16px] text-[#33a7f5]">
              Skip step
              <Image src="/figma/arrow-right.svg" alt="" width={18} height={18} />
            </Link>
          </div>
          <div className="flex w-full flex-col items-start justify-between gap-[32px] rounded-[20px] border border-[#e4e4e4] bg-white p-[20px] md:p-[70px] lg:min-h-[690px]">
            {current === 'PROFILE' && <ProfileStep onDone={after} />}
            {current === 'IDENTITY' && <IdentityStep kyc={kyc} onDone={after} />}
            {current === 'LIVENESS' && <LivenessStep kyc={kyc} onDone={after} />}
          </div>
        </div>
      </div>
      {approved && <ApprovedModal idType={kyc.check?.idType ?? 'ID'} onContinue={() => router.push('/dashboard?setup=1')} />}
    </Frame>
  );
}

/** Figma "Overview" 6096:31754 + "Dashboard panels" 6096:31349. */
function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="flex w-full flex-col items-center pb-[20px]">
      <div className="flex w-full flex-col gap-[8px] px-[12px] py-[20px] md:px-[36px]">
        <h1 className="font-[family-name:var(--font-arimo)] text-[24px] leading-[32px] tracking-[0.12px] text-black">Complete KYC</h1>
        <nav aria-label="Breadcrumb" className="flex items-center gap-[8px] text-[14px] leading-[20px] tracking-[0.07px]">
          <Link href="/dashboard" className="font-medium text-[#33a7f5]">Dashboard</Link>
          <span className="font-medium text-[#bec2cc]">/</span>
          <span className="text-[#727a90]">Onboarding</span>
        </nav>
      </div>
      <div className="w-[calc(100%-24px)] max-w-[1400px] rounded-[32px] border border-[#e4e4e4] bg-white px-[16px] pb-[20px] pt-[16px] md:w-[calc(100%-40px)]">{children}</div>
    </div>
  );
}

function Heading({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="flex w-full flex-col items-start gap-[4px]">
      <h2 className="text-[22px] font-medium text-[#171918] md:text-[28px]">{title}</h2>
      <p className="text-[16px] leading-[25px] text-[#475467] md:text-[18px]">{sub}</p>
    </div>
  );
}

function Alert({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="w-full rounded-[12px] border border-[#fda29b] bg-[#fef3f2] px-[14px] py-[10px] text-[14px] leading-[20px] text-[#b42318]">
      {children}
    </p>
  );
}

const fieldBox = (error?: string) =>
  clsx('flex h-[60px] w-full items-center gap-[8px] overflow-clip rounded-[12px] border bg-white shadow-[0px_1px_2px_0px_rgba(16,24,40,0.05)]', error ? 'border-[#fda29b]' : 'border-[#d0d5dd] focus-within:border-[#33a7f5]');
const label = 'text-[14px] font-medium leading-[20px] text-[#344054]';
const fieldError = 'text-[14px] leading-[20px] text-[#d92d20]';

function ProfileStep({ onDone }: { onDone: () => Promise<void> }) {
  const { me } = useMe();
  const f = useForm(profileSchema);
  const [phone, setPhone] = useState((me.phoneNumber ?? '').replace(/^0/, ''));
  return (
    <form
      noValidate
      className="flex w-full flex-1 flex-col justify-between gap-[32px]"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await f.submit({ country: 'NG', phoneNumber: `+234${phone.replace(/\D/g, '')}` }, (d) => api('/me/profile', { method: 'PATCH', body: d }));
        if (ok !== undefined) await onDone();
      }}
    >
      <div className="flex w-full flex-col gap-[43px]">
        <Heading title="Profile Basics" sub="Select your operating region and default currency for salary processing." />
        <div className="flex w-full flex-col gap-[16px]">
          {f.error && <Alert>{f.error}</Alert>}
          <div className="flex w-full flex-col gap-[6px]">
            <label htmlFor="country" className={label}>Country</label>
            {/* PaySplit runs in Nigeria only for now (PRD FR-03); the board's dropdown holds that one country. */}
            <div className={clsx(fieldBox(f.fieldErrors.country), 'relative px-[14px]')}>
              <select id="country" value="NG" onChange={() => undefined} className="h-full w-full appearance-none bg-transparent text-[16px] leading-[24px] text-[#667085] outline-none">
                <option value="NG">Nigeria</option>
              </select>
              <Image src="/figma/chevron-down.svg" alt="" width={24} height={24} className="pointer-events-none absolute right-[14px]" />
            </div>
          </div>
          <div className="flex w-full flex-col gap-[6px]">
            <label htmlFor="phone" className={label}>Mobile Phone Number</label>
            <div className={fieldBox(f.fieldErrors.phoneNumber)}>
              <span className="flex h-full items-center border-r border-[#d0d5dd] px-[12px]">
                <span className="flex w-[67px] items-center justify-between text-[16px] leading-[24px] text-[#667085]">
                  +234
                  <Image src="/figma/chevron-down-20.svg" alt="" width={20} height={20} />
                </span>
              </span>
              <input
                id="phone"
                inputMode="tel"
                autoComplete="tel-national"
                placeholder="803 456 7890"
                maxLength={13}
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/[^\d ]/g, ''))}
                aria-invalid={!!f.fieldErrors.phoneNumber}
                className="min-w-0 flex-1 bg-transparent pr-[14px] text-[16px] leading-[24px] text-[#101828] outline-none placeholder:text-[#667085]"
              />
            </div>
            {f.fieldErrors.phoneNumber && <p className={fieldError}>{f.fieldErrors.phoneNumber}</p>}
          </div>
        </div>
      </div>
      <PrimaryButton busy={f.busy}>Continue</PrimaryButton>
    </form>
  );
}

function RegionCard({ title, sub, on, onClick }: { title: string; sub: string; on: boolean; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick} className={clsx('flex min-w-0 flex-1 items-start gap-[20px] rounded-[14px] border p-[12px] text-left font-[family-name:var(--font-dm)] text-[14px]', on ? 'border-black' : 'border-[#eaeaea]')}>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={clsx('font-medium leading-[1.55]', on ? 'text-black' : 'text-[#131316]')}>{title}</span>
        <span className="leading-[1.4] text-[#888]">{sub}</span>
      </span>
      {on ? <Image src="/figma/radio-on.svg" alt="" width={24} height={24} /> : <span className="size-[24px] shrink-0 rounded-[12px] border-[1.5px] border-[#e5e7ea]" />}
    </button>
  );
}

function Tabs<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    // Each option takes an equal share of the bar, so the selected background spans its half (BVN or NIN alike).
    <div role="tablist" className="flex w-full items-stretch rounded-[14px] bg-[#f9f9f9] p-[3px]">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          role="tab"
          aria-selected={value === o.v}
          onClick={() => onChange(o.v)}
          className={clsx('min-h-[44px] flex-1 px-[8px] py-[8px] text-center text-[14px] leading-[1.3]', value === o.v ? 'rounded-[12px] border border-white bg-[rgba(0,0,0,0.05)] font-medium text-black' : 'rounded-[8px] text-[#888]')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function IdentityStep({ kyc, onDone }: { kyc: KycState; onDone: () => Promise<void> }) {
  const f = useForm(kycIdentitySchema);
  const [region, setRegion] = useState<'NG' | 'INTL'>('NG');
  const [idType, setIdType] = useState<'BVN' | 'NIN'>('BVN');
  const [doc, setDoc] = useState<'PASSPORT' | 'LICENSE'>('PASSPORT');
  const [idNumber, setIdNumber] = useState('');
  const status = kyc.status === 'REJECTED' ? `We could not verify your identity${kyc.check?.reason ? `: ${kyc.check.reason}` : '.'} Contact support if you think this is wrong.` : kyc.status === 'ACTION_REQUIRED' ? `Please try again${kyc.check?.reason ? `: ${kyc.check.reason}` : '.'}` : null;
  return (
    <form
      noValidate
      className="flex w-full flex-1 flex-col justify-between gap-[32px]"
      onSubmit={async (e) => {
        e.preventDefault();
        if (region !== 'NG') return;
        const ok = await f.submit({ idType, idNumber }, (d) => api('/kyc/identity', { method: 'POST', body: d }));
        if (ok !== undefined) await onDone();
      }}
    >
      <div className="flex w-full flex-col gap-[43px]">
        <Heading title="Select Verification Region" sub="Provide government identification credentials corresponding to your country." />
        <div className="flex w-full flex-col gap-[24px]">
          {(f.error || status) && <Alert>{f.error ?? status}</Alert>}
          {kyc.sandboxMode && region === 'NG' && (
            <p className="rounded-[12px] border border-[#b2ddff] bg-[#eff8ff] px-[16px] py-[12px] text-[14px] leading-[20px] text-[#175cd3]">
              Test mode: Dojah accepts its sandbox BVN 22222222222 or NIN 70123456789. Real identity numbers cannot be verified here. The name on your PaySplit account must also match the test record.
            </p>
          )}
          <div role="radiogroup" aria-label="Verification region" className="flex w-full flex-col gap-[10px] sm:flex-row">
            <RegionCard title="Nigeria Identity" sub="BVN + NIN" on={region === 'NG'} onClick={() => setRegion('NG')} />
            <RegionCard title="International ID" sub="Passport / Driver's License" on={region === 'INTL'} onClick={() => setRegion('INTL')} />
          </div>
          <div className="flex w-full flex-col gap-[6px]">
            <span className={label}>Select Identity Verification Method *</span>
            {region === 'NG' ? (
              <>
                <Tabs value={idType} onChange={setIdType} options={[{ v: 'BVN', label: 'Bank Verification Number (BVN)' }, { v: 'NIN', label: 'National ID (NIN)' }]} />
                <div className={clsx(fieldBox(f.fieldErrors.idNumber), 'px-[14px]')}>
                  <input
                    aria-label={idType === 'BVN' ? 'BVN' : 'NIN'}
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={11}
                    placeholder="e.g,. 22234918239"
                    value={idNumber}
                    onChange={(e) => setIdNumber(e.target.value.replace(/\D/g, ''))}
                    aria-invalid={!!f.fieldErrors.idNumber}
                    className="min-w-0 flex-1 bg-transparent text-[16px] leading-[24px] text-[#101828] outline-none placeholder:text-[#667085]"
                  />
                </div>
                {f.fieldErrors.idNumber && <p className={fieldError}>{f.fieldErrors.idNumber}</p>}
                <p className="text-[14px] leading-[20px] text-[#475467]">
                  {idType === 'BVN' ? 'Dial *565*0# on your registered mobile number to check BVN. ' : ''}Your identifier is strictly encrypted and transmitted via secure TLS to the approved verification provider. It is never logged in plaintext.
                </p>
              </>
            ) : (
              <>
                <Tabs value={doc} onChange={setDoc} options={[{ v: 'PASSPORT', label: 'Passport' }, { v: 'LICENSE', label: 'Driver’s License' }]} />
                <div className="flex w-full flex-col items-center gap-[12px] rounded-[12px] border border-[#e4e7ec] bg-white px-[24px] py-[16px] opacity-60" aria-disabled>
                  <span className="relative size-[40px] rounded-[28px] border-[6px] border-[#f9fafb] bg-[#f2f4f7]">
                    <Image src="/figma/upload-cloud.svg" alt="" width={20} height={20} className="absolute left-[4px] top-[4px]" />
                  </span>
                  <span className="text-center text-[14px] leading-[20px] text-[#475467]">
                    <span className="font-semibold text-[#202d62]">Click to upload</span> or drag and drop
                  </span>
                  <span className="text-[12px] leading-[18px] text-[#475467]">PNG, JPG (up to 2MB)</span>
                </div>
                {/* PRD FR-04: only supported jurisdictions are shown as usable. No international provider is configured yet. */}
                <p className="text-[14px] leading-[20px] text-[#475467]">International ID checks are not available yet. PaySplit currently verifies Nigerian BVN or NIN only.</p>
              </>
            )}
          </div>
        </div>
      </div>
      {region === 'NG' ? (
        <PrimaryButton busy={f.busy}>{idType === 'BVN' ? 'Verify BVN' : 'Verify NIN'}</PrimaryButton>
      ) : (
        <button type="button" disabled className="flex h-[60px] w-full items-center justify-center rounded-[12px] bg-[#33a7f5] text-[16px] font-medium text-white opacity-50">
          Submit for verification
        </button>
      )}
    </form>
  );
}

function LivenessStep({ kyc, onDone }: { kyc: KycState; onDone: () => Promise<void> }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [cam, setCam] = useState<'starting' | 'live' | 'denied'>('starting');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setError(null);
    setCam('starting');
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 640 } });
      if (video.current) {
        video.current.srcObject = stream.current;
        await video.current.play();
      }
      setCam('live');
    } catch {
      setCam('denied');
    }
  }
  useEffect(() => {
    if (kyc.step === 'LIVENESS') void start();
    return () => stream.current?.getTracks().forEach((t) => t.stop());
  }, [kyc.step]);

  async function shoot() {
    const v = video.current;
    if (!v || cam !== 'live') return start();
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')?.drawImage(v, 0, 0);
    const shot = c.toDataURL('image/jpeg', 0.85);
    // A 160px centre-square thumbnail becomes the profile photo; the full selfie is only sent for the check.
    const t = document.createElement('canvas');
    const side = Math.min(v.videoWidth, v.videoHeight);
    t.width = t.height = 160;
    t.getContext('2d')?.drawImage(v, (v.videoWidth - side) / 2, (v.videoHeight - side) / 2, side, side, 0, 0, 160, 160);
    const thumb = t.toDataURL('image/jpeg', 0.8).replace(/^data:image\/jpeg;base64,/, '');
    setBusy(true);
    setError(null);
    try {
      await api('/kyc/liveness', { method: 'POST', body: { selfieImage: shot.replace(/^data:image\/jpeg;base64,/, ''), avatarImage: thumb } });
      stream.current?.getTracks().forEach((t) => t.stop());
      await onDone();
    } catch (e) {
      setError(`${errorMessage(e)} You can take the shot again.`);
    } finally {
      setBusy(false);
    }
  }

  const pending = kyc.status === 'PENDING_REVIEW';
  const done = kyc.step === 'DONE';
  return (
    <div className="flex w-full flex-1 flex-col justify-between gap-[32px]">
      <div className="flex w-full flex-col gap-[43px]">
        <Heading title="Biometric Liveness Verification" sub="Ensure you are in good lighting. Look directly into the camera frame." />
        <div className="flex w-full flex-col items-center gap-[12px]">
          {error && <Alert>{error}</Alert>}
          {cam === 'denied' && !done && !pending && <Alert>Camera access was blocked. Allow the camera for this site in your browser settings, then press Take shot.</Alert>}
          {pending && <Alert>Your selfie is with our team for review. Your status is Pending review, not approved yet. We will email you when there is a decision.</Alert>}
          <div className="relative flex h-[329px] w-full items-center justify-center overflow-clip rounded-[20px] border border-[rgba(255,255,255,0.13)] bg-white">
            <Image src="/figma/selfie-bg.png" alt="" fill sizes="704px" className="rounded-[20px] object-cover opacity-[0.07]" />
            <div className="relative size-[259px] overflow-hidden rounded-[155.09px] border-[3.49px] border-[#093] bg-[#f2f4f7]">
              <video ref={video} playsInline muted aria-label="Camera preview" className={clsx('size-full -scale-x-100 object-cover', cam !== 'live' && 'hidden')} />
            </div>
          </div>
          <p className="w-full text-center text-[14px] font-medium leading-[20px] text-black">Position your face inside the oval</p>
        </div>
      </div>
      {done ? (
        <Link href="/dashboard" className="flex h-[60px] w-full items-center justify-center rounded-[12px] bg-[#33a7f5] text-[16px] font-medium text-white">
          Go to Dashboard
        </Link>
      ) : (
        <PrimaryButton type="button" busy={busy || cam === 'starting'} onClick={shoot}>
          Take shot
        </PrimaryButton>
      )}
    </div>
  );
}

/** Figma "Modal" 6101:33210 over a 40% black backdrop (6412:10630). */
function ApprovedModal({ idType, onContinue }: { idType: string; onContinue: () => void }) {
  // One navigation only: a double click must not fire twice or leave the modal half-reacting.
  const [going, setGoing] = useState(false);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(0,0,0,0.4)] p-[16px]" role="dialog" aria-modal="true" aria-labelledby="approved-title">
      <div className="flex w-full max-w-[415px] flex-col items-center overflow-clip rounded-[20px] bg-white shadow-[0px_20px_24px_-4px_rgba(16,24,40,0.1),0px_8px_8px_-4px_rgba(16,24,40,0.04)]">
        <div className="flex w-full flex-col items-start gap-[20px] p-[24px]">
          <div className="relative h-[226px] w-full overflow-hidden">
            <RayBadge dy={7.6} />
          </div>
          <div className="mx-auto flex w-full max-w-[367px] flex-col items-center gap-[8px] text-center">
            <p id="approved-title" className="text-[24px] leading-[1.1] tracking-[-0.96px] text-[#232323]">Identity Approved</p>
            <p className="max-w-[330px] text-[16px] leading-[1.5] text-[#6c6c6c]">Your {idType} and liveness check have been authenticated by the provider.</p>
          </div>
        </div>
        <div className="flex w-full flex-col">
          {/* eslint-disable-next-line @next/next/no-img-element -- divider asset from the board */}
          <img src="/figma/divider.svg" alt="" className="block h-[25px] w-full" />
          <div className="flex w-full px-[24px] pb-[24px]">
            <PrimaryButton type="button" busy={going} onClick={() => { if (going) return; setGoing(true); onContinue(); }}>
              {going ? 'Opening checklist…' : 'Continue to Setup Checklist'}
            </PrimaryButton>
          </div>
        </div>
      </div>
    </div>
  );
}

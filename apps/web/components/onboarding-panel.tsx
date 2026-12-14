'use client';
import Link from 'next/link';
import type { Me } from '@/lib/types';
import { TopRightLayer } from './top-right-layer';

/** Steps of the Complete Onboarding panel, computed from the records /me already returns (never a stored flag). */
export function onboardingSteps(me: Pick<Me, 'kycStatus' | 'checklist'>) {
  const has = (k: string) => me.checklist.find((c) => c.key === k)?.done ?? false;
  const steps = [
    { key: 'signup', title: 'Signup Account', sub: 'Create your Paysplit account', done: true, href: null },
    { key: 'kyc', title: 'Complete KYC', sub: 'Verify using a government-issued ID', done: me.kycStatus === 'APPROVED', href: '/onboarding' },
    { key: 'setup', title: 'Setup Checklist', sub: 'Add salary source and set your first rule.', done: has('salaryDay') && has('destination') && has('rule'), href: '/dashboard?setup=1' },
  ];
  const done = steps.filter((s) => s.done).length;
  // 1 of 3 reads 34% on the board, so round up.
  return { steps, pct: Math.ceil((done / steps.length) * 100), complete: done === steps.length };
}

function Ring({ pct }: { pct: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <svg width="96" height="96" viewBox="0 0 96 96" role="img" aria-label={`${pct}% complete`} className="shrink-0">
      <circle cx="48" cy="48" r={r} fill="none" stroke="#eaf6ff" strokeWidth="16" />
      <circle cx="48" cy="48" r={r} fill="none" stroke="#33a7f5" strokeWidth="16" strokeDasharray={`${(pct / 100) * c} ${c}`} transform="rotate(-90 48 48)" />
      <text x="48" y="54" textAnchor="middle" className="fill-[#171918] text-[16px] font-medium">{pct}%</text>
    </svg>
  );
}

/** "Complete Onboarding" popover from the board: progress ring and the three steps, opened at the top right. */
export function OnboardingPanel({ me, onClose }: { me: Pick<Me, 'kycStatus' | 'checklist'>; onClose: () => void }) {
  const { steps, pct } = onboardingSteps(me);
  return (
    <TopRightLayer label="Complete onboarding" onClose={onClose} width={360}>
      <div className="bg-[#f9f9f9] p-[8px]">
        <p className="px-[12px] py-[8px] text-[14px] text-[#555653]">Complete Onboarding</p>
        <div className="flex flex-col gap-[12px] rounded-[16px] bg-white p-[12px]">
          <div className="flex items-center gap-[12px]">
            <div className="min-w-0 flex-1">
              <p className="text-[22px] font-semibold leading-[1.2] text-[#171918]">Complete your account setup</p>
              <p className="mt-[6px] text-[13px] text-[#555653]">Verify your account to upgrade to a Tier 2. Unlock splitting and get a dedicated account number</p>
            </div>
            <Ring pct={pct} />
          </div>
          {steps.map((s) => (
            <div key={s.key} className="flex items-center gap-[12px] rounded-[12px] border border-[#e4e4e4] p-[12px]">
              <span className="min-w-0 flex-1">
                <span className="block text-[16px] font-medium text-[#171918]">{s.title}</span>
                <span className="block text-[13px] text-[#555653]">{s.sub}</span>
              </span>
              {s.done ? (
                <span className="flex items-center gap-[6px] rounded-full bg-[#ecfdf3] px-[10px] py-[4px] text-[12px] text-[#0f9523]">
                  <span aria-hidden className="flex size-[14px] items-center justify-center rounded-full bg-[#0f9523] text-[9px] text-white">✓</span> Done
                </span>
              ) : (
                <Link href={s.href!} onClick={onClose} className="flex h-[36px] min-w-[64px] items-center justify-center rounded-[8px] bg-[#33a7f5] px-[12px] text-[14px] text-white">
                  Start
                </Link>
              )}
            </div>
          ))}
        </div>
      </div>
    </TopRightLayer>
  );
}

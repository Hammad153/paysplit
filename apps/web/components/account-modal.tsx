'use client';
import Image from 'next/image';
import { UserAvatar } from '@/components/user-avatar';
import Link from 'next/link';
import { useState } from 'react';
import { useMe } from '@/lib/session';
import { useToast } from './feedback';
import { SignOutDialog } from './sign-out-dialog';
import { TopRightLayer } from './top-right-layer';

/** Figma account card 6170:43191 and sign-out confirm 6170:44337. Opened from the profile chip and "View Account Details". */
export function AccountModal({ onClose }: { onClose: () => void }) {
  const { me } = useMe();
  const toast = useToast();
  // Step one of the two-step sign-out: "Log Out" here only opens the board's confirm.
  const [confirm, setConfirm] = useState(false);
  const acct = me.collectionAccount?.status === 'ACTIVE' ? me.collectionAccount : null;
  const btn = 'flex h-[60px] items-center justify-center rounded-[12px] text-[16px]';

  if (confirm) return <SignOutDialog onCancel={() => setConfirm(false)} />;
  return (
    <TopRightLayer label="Account details" onClose={onClose}>
          <>
            <div className="flex items-center gap-[12px] border-b border-[#e4e4e4] px-[24px] py-[20px]">
              <UserAvatar me={me} size={42} />
              <span className="flex-1">
                <span className="block text-[20px] font-medium text-[#101828]">
                  {me.firstName} {me.lastName}
                </span>
                <span className="block text-[14px] text-[#667085]">{me.kycStatus === 'APPROVED' ? 'Tier 2' : 'Tier 1'}</span>
              </span>
              <button onClick={onClose} aria-label="Close" className="flex size-[44px] items-center justify-center">
                <Image src="/figma/x-close.svg" alt="" width={24} height={24} />
              </button>
            </div>
            <div className="space-y-[14px] border-b border-[#e4e4e4] px-[24px] py-[20px]">
              {acct?.accountNumber ? (
                <>
                  <div className="flex items-start justify-between">
                    <span>
                      <span className="block text-[14px] text-[#667085]">Account Number:</span>
                      <span className="block text-[26px] font-medium tracking-wide text-[#101828] tabular-nums">{acct.accountNumber}</span>
                    </span>
                    <button
                      aria-label="Copy account number"
                      className="flex size-[44px] items-center justify-center"
                      onClick={() => navigator.clipboard.writeText(acct.accountNumber!).then(() => toast('ok', 'Account number copied'), () => toast('bad', 'Could not copy. Select the number instead.'))}
                    >
                      <span className="relative size-[20px]">
                        <span className="absolute right-0 top-0 size-[14px] rounded-[4px] bg-[#0f9523]" />
                        <span className="absolute bottom-0 left-0 size-[14px] rounded-[4px] border-2 border-white bg-[#0f9523]" />
                      </span>
                    </button>
                  </div>
                  <p>
                    <span className="block text-[14px] text-[#667085]">Account Name:</span>
                    <span className="block text-[16px] text-[#101828]">{acct.accountName}</span>
                  </p>
                  <p>
                    <span className="block text-[14px] text-[#667085]">Bank Name:</span>
                    <span className="block text-[16px] text-[#101828]">{acct.bankName}</span>
                  </p>
                </>
              ) : (
                <p className="text-[14px] leading-[20px] text-[#475467]">
                  {me.collectionAccount?.status === 'FAILED' ? 'We could not open your account number. Retry from Settings.' : me.collectionAccount ? 'Your account number is being opened. Check back in a minute.' : 'Verify your identity to get a dedicated account number for your salary.'}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-[12px] p-[24px]">
              <button onClick={() => setConfirm(true)} className={`${btn} border border-[#d0d5dd] text-[#344054]`}>
                Log Out
              </button>
              <Link href={acct ? '/settings' : '/onboarding'} onClick={onClose} className={`${btn} bg-[#33a7f5] text-white`}>
                {acct ? 'View Profile' : 'Verify identity'}
              </Link>
            </div>
          </>
    </TopRightLayer>
  );
}

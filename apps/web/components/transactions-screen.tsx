'use client';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { LedgerPanel } from './ledger';
import { TransactionModal } from './transaction-modal';

/** Figma Transactions 6049:27749 with the details modal 6517:13016. */
export function TransactionsScreen({ openId }: { openId?: string }) {
  const router = useRouter();
  return (
    <>
    <div className="pb-[20px]">
      <div className="flex flex-col gap-[16px] px-[12px] py-[20px] md:flex-row md:items-center md:justify-between md:px-[36px]">
        <div>
          <h1 className="text-[24px] leading-[29px] text-[#171918]">Transactions</h1>
          <p className="mt-[12px] flex gap-[8px] text-[14px]">
            <Link href="/dashboard" className="text-[#33a7f5]">
              Dashboard
            </Link>
            <span className="text-[#c1c1c1]">/</span>
            <span className="text-[#7c7c7c]">Transactions</span>
          </p>
        </div>
        <a href="/api/statements?format=csv" download className="flex h-[60px] items-center justify-center gap-[8px] rounded-[12px] bg-[#33a7f5] px-[16px] text-[14px] text-white">
          <Image src="/figma/export-16.svg" alt="" width={16} height={16} /> Export Statement CSV
        </a>
      </div>
      <div className="mx-[12px] rounded-[32px] border border-[#e4e4e4] bg-white p-[8px] md:mx-[20px] md:p-[16px]">
        <LedgerPanel title="Transaction & Splits History" pageSize={10} tabs={['All', 'Wallet', 'Beneficiary']} showReference withTime footer="pager" />
      </div>
      {openId && <TransactionModal id={openId} onClose={() => router.push('/transactions', { scroll: false })} />}
    </div>
    </>
  );
}

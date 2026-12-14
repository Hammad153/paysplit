'use client';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import useSWR from 'swr';
import { formatNaira } from '@paysplit/contracts';
import { fetcher } from '@/lib/api';
import { LedgerPanel } from './ledger';
import { TransactionModal } from './transaction-modal';

interface StatementTotals {
  salaryReceivedKobo: number;
  allocatedToWalletsKobo: number;
  transferredToBeneficiariesKobo: number;
  pendingKobo: number;
  failedKobo: number;
}

/** Figma Transactions 6049:27749 with the details modal 6517:13016. */
export function TransactionsScreen({ openId }: { openId?: string }) {
  const router = useRouter();
  const [filters, setFilters] = useState(() => new URLSearchParams());
  const query = filters.toString();
  const { data: totals } = useSWR<StatementTotals>(`/statements/summary${query ? `?${query}` : ''}`, fetcher, { keepPreviousData: true });
  const href = (format: 'csv' | 'pdf') => `/api/statements?${new URLSearchParams({ ...Object.fromEntries(filters), format })}`;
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
        <div className="flex flex-wrap gap-[8px]">
          <a href={href('csv')} download className="flex h-[60px] items-center justify-center gap-[8px] rounded-[12px] bg-[#33a7f5] px-[16px] text-[14px] text-white">
            <Image src="/figma/export-16.svg" alt="" width={16} height={16} /> Statement CSV
          </a>
          <a href={href('pdf')} download className="flex h-[60px] items-center justify-center gap-[8px] rounded-[12px] border border-[#33a7f5] px-[16px] text-[14px] text-[#33a7f5]">
            <Image src="/figma/export-16.svg" alt="" width={16} height={16} /> Statement PDF
          </a>
        </div>
      </div>
      {totals && (
        <dl aria-label="Totals for the selected filters" className="mx-[12px] mb-[12px] grid grid-cols-2 gap-[8px] md:mx-[20px] md:grid-cols-4">
          {[
            ['Salary received', totals.salaryReceivedKobo],
            ['Allocated to wallets', totals.allocatedToWalletsKobo],
            ['Sent to beneficiaries', totals.transferredToBeneficiariesKobo],
            ['Pending / failed (not counted)', totals.pendingKobo + totals.failedKobo],
          ].map(([label, kobo]) => (
            <div key={label as string} className="rounded-[16px] border border-[#e4e4e4] bg-white p-[12px]">
              <dt className="text-[12px] text-[#555653]">{label}</dt>
              <dd className="text-[16px] font-medium tabular-nums text-[#171918]">{formatNaira(kobo as number)}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="mx-[12px] rounded-[32px] border border-[#e4e4e4] bg-white p-[8px] md:mx-[20px] md:p-[16px]">
        <LedgerPanel title="Transaction & Splits History" pageSize={10} tabs={['All', 'Wallet', 'Beneficiary']} showReference withTime footer="pager" advancedFilters onFilterChange={setFilters} />
      </div>
      {openId && <TransactionModal id={openId} onClose={() => router.push('/transactions', { scroll: false })} />}
    </div>
    </>
  );
}

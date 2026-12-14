'use client';
import { formatNaira } from '@paysplit/contracts';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import useSWR from 'swr';
import { ApiError, errorMessage, fetcher } from '@/lib/api';
import type { Activity } from '@/lib/types';
import { StatusBadge } from './ledger';

type Detail = Activity & {
  transfer: { reference: string; status: string; failureReason: string | null } | null;
  beneficiary: { name: string; bankName: string; accountLast4: string; accountName: string } | null;
  run: { id: string } | null;
};

const TYPE: Record<string, string> = { PAY_IN: 'Salary', SPLIT_TO_WALLET: 'Wallet', SPLIT_TO_BENEFICIARY: 'Beneficiary', TRANSFER_REVERSAL: 'Reversal', WALLET_TO_SALARY: 'Wallet withdrawal' };

const stamp = (iso: string) => {
  const d = new Date(iso);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Lagos', ...o }).format(d);
  return `${f({ month: 'short', day: '2-digit', year: 'numeric' })} at ${f({ hour: '2-digit', minute: '2-digit', hour12: true })}`;
};

/** Figma "Transaction Details" modal 6517:13016. */
export function TransactionModal({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: t, error, mutate } = useSWR<Detail>(`/transactions/${id}`, fetcher);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => (document.removeEventListener('keydown', onKey), prev?.focus());
  }, [onClose]);

  const rows: [string, string][] = t
    ? [
        [t.direction === 'in' ? 'Sender / Source' : 'Recipient / Destination', t.counterpartyName],
        ['Destination Type', TYPE[t.kind] ?? t.kind],
        ['Timestamp', stamp(t.createdAt)],
        ['Settlement Reference', `Ref: ${t.reference}`],
        ...(t.transfer ? ([['Transfer Reference', t.transfer.reference]] as [string, string][]) : []),
        ...(t.beneficiary ? ([['Bank Account', `${t.beneficiary.bankName} •••• ${t.beneficiary.accountLast4}`]] as [string, string][]) : []),
        ...(t.status === 'PENDING' || t.status === 'RETRYING' ? ([['Status note', 'Waiting for the bank to confirm. This is not a failure; we keep checking.']] as [string, string][]) : []),
        ...(t.transfer?.failureReason ? ([['Why it failed', t.transfer.failureReason]] as [string, string][]) : []),
        ...(t.memo ? ([['Note', t.memo]] as [string, string][]) : []),
      ]
    : [];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-[12px]">
      <button aria-label="Close" onClick={onClose} className="fixed inset-0 bg-black/40 backdrop-blur-[2px]" />
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="tx-title" className="relative w-full max-w-[480px] overflow-hidden rounded-t-[20px] bg-white shadow-[0_20px_40px_rgba(16,24,40,0.12)] outline-none md:rounded-[20px]">
        <div className="flex items-center justify-between px-[24px] py-[16px]">
          <h2 id="tx-title" className="text-[18px] font-medium text-[#101828]">
            Transaction Details
          </h2>
          <button onClick={onClose} aria-label="Close" className="flex size-[44px] items-center justify-center">
            <Image src="/figma/x-close.svg" alt="" width={24} height={24} />
          </button>
        </div>
        <div className="bg-[#f5f7fa] px-[24px] py-[24px]">
          {error ? (
            <div className="rounded-[4px] bg-white p-[24px] text-center">
              <p className="text-[14px] text-[#171918]">{error instanceof ApiError && error.status === 404 ? 'We could not find this transaction.' : errorMessage(error)}</p>
              {!(error instanceof ApiError && error.status === 404) && (
                <button onClick={() => mutate()} className="mt-[12px] h-[44px] rounded-[12px] border border-[#d0d5dd] px-[16px] text-[14px]">
                  Try again
                </button>
              )}
            </div>
          ) : !t ? (
            <div className="skeleton h-[356px] rounded-[4px]" aria-busy />
          ) : (
            <div className="bg-white">
              <div className="flex flex-col items-center gap-[4px] border-b border-[#e4e4e4] px-[24px] py-[24px]">
                <p className="text-[14px] text-[#344054]">{t.direction === 'in' ? 'Total Received Amount' : 'Total Disbursed Amount'}</p>
                <p className="text-[36px] font-semibold leading-[44px] text-black tabular-nums">{formatNaira(t.amountKobo).replace(/\.00$/, '')}</p>
                <StatusBadge status={t.status} />
              </div>
              <dl className="space-y-[20px] px-[24px] py-[32px] text-[14px]">
                {rows.map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-[16px]">
                    <dt className="text-[#667085]">{k}</dt>
                    <dd className={k.startsWith('Recipient') || k.startsWith('Sender') || k === 'Destination Type' ? 'text-right font-semibold text-[#101828]' : 'text-right text-[#101828]'}>{v}</dd>
                  </div>
                ))}
              </dl>
              {t.run && (
                <Link href={`/splits/${t.run.id}`} className="block border-t border-[#e4e4e4] px-[24px] py-[14px] text-[14px] text-[#33a7f5]">
                  View the split run
                </Link>
              )}
            </div>
          )}
        </div>
        <div className="flex justify-end border-t border-[#e4e4e4] px-[24px] py-[20px]">
          {t?.status === 'SUCCESS' ? (
            <a href={`/api/transactions/${id}/receipt.pdf`} className="flex min-h-[44px] items-center gap-[8px] px-[16px] text-[16px] text-[#101828]">
              <Image src="/figma/export-16.svg" alt="" width={18} height={18} className="invert" /> Download receipt
            </a>
          ) : (
            <p className="px-[16px] py-[10px] text-[13px] text-[#667085]">{t ? 'A receipt is available once the transaction succeeds.' : ''}</p>
          )}
        </div>
      </div>
    </div>
  );
}

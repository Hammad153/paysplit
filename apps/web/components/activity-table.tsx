'use client';
import { formatDate } from '@paysplit/contracts';
import { ArrowDownLeft, ArrowUpRight, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { kindLabel } from '@/lib/labels';
import type { Activity } from '@/lib/types';
import { Badge, Money } from './ui';

/** Desktop: table. Phone: name + one value + chevron rows. */
export function ActivityTable({ items }: { items: Activity[] }) {
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-muted">
            <tr className="border-b border-line">
              <th className="py-3 pr-4 font-medium">Destination / source</th>
              <th className="py-3 pr-4 font-medium">Type</th>
              <th className="py-3 pr-4 font-medium">Category</th>
              <th className="py-3 pr-4 font-medium">Date</th>
              <th className="py-3 pr-4 font-medium">Status</th>
              <th className="py-3 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((t) => (
              <tr key={t.id} className="border-b border-line last:border-0 hover:bg-surface-2">
                <td className="py-3 pr-4">
                  <Link href={`/transactions/${t.id}`} className="flex items-center gap-3 font-medium">
                    <Dir d={t.direction} />
                    {t.counterpartyName}
                  </Link>
                </td>
                <td className="py-3 pr-4 text-muted">{kindLabel[t.kind] ?? t.kind}</td>
                <td className="py-3 pr-4 text-muted capitalize">{t.category.toLowerCase()}</td>
                <td className="py-3 pr-4 text-muted">{formatDate(t.createdAt, true)}</td>
                <td className="py-3 pr-4">
                  <Badge status={t.status} />
                </td>
                <td className="py-3 text-right font-semibold">
                  <Money kobo={t.amountKobo} signed={t.direction} className={t.direction === 'in' ? 'text-ok' : ''} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line md:hidden">
        {items.map((t) => (
          <li key={t.id}>
            <Link href={`/transactions/${t.id}`} className="flex min-h-14 items-center gap-3 py-2">
              <Dir d={t.direction} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{t.counterpartyName}</span>
                <span className="block text-xs text-muted">
                  {formatDate(t.createdAt)} · {t.status === 'SUCCESS' ? kindLabel[t.kind] : <Badge status={t.status} />}
                </span>
              </span>
              <Money kobo={t.amountKobo} signed={t.direction} className={`text-sm font-semibold ${t.direction === 'in' ? 'text-ok' : ''}`} />
              <ChevronRight className="size-4 text-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function Dir({ d }: { d: 'in' | 'out' }) {
  return (
    <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${d === 'in' ? 'bg-ok-soft text-ok' : 'bg-accent-soft text-accent-strong'}`} aria-label={d === 'in' ? 'Money in' : 'Money out'}>
      {d === 'in' ? <ArrowDownLeft className="size-4" /> : <ArrowUpRight className="size-4" />}
    </span>
  );
}

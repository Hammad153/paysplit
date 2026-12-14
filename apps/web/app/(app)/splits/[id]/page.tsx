'use client';
import { formatDate, formatNaira, formatPercent } from '@paysplit/contracts';
import Link from 'next/link';
import { use } from 'react';
import useSWR from 'swr';
import { Badge, Card, Empty, LoadError, Money, PageSkeleton } from '@/components/ui';
import { ApiError, errorMessage, fetcher } from '@/lib/api';
import type { Run, RunItem } from '@/lib/types';

type Detail = Run & { salaryPayment: { amountKobo: number; receivedAt: string; senderName: string | null; source: string } | null; items: RunItem[] };

export default function RunDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: r, error, mutate } = useSWR<Detail>(`/splits/runs/${id}`, fetcher, {
    refreshInterval: (d) => (d && ['PENDING', 'PROCESSING'].includes(d.status) ? 4000 : 0),
  });
  if (error instanceof ApiError && error.status === 404) return <Empty title="Split not found" body="It may belong to another account." />;
  if (error) return <LoadError message={errorMessage(error)} retry={() => mutate()} />;
  if (!r) return <PageSkeleton />;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/splits" className="text-sm text-muted hover:text-ink">
        ← Splits
      </Link>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-sm text-muted">
              {r.trigger === 'AUTO' ? 'Automatic split' : 'Manual split'} · {formatDate(r.createdAt, true)}
            </p>
            <p className="mt-1 text-2xl font-semibold">
              <Money kobo={r.allocatedKobo} /> of <Money kobo={r.baseKobo} />
            </p>
            {r.salaryPayment && (
              <p className="text-sm text-muted">
                Salary from {r.salaryPayment.senderName ?? 'your employer'}
                {r.salaryPayment.source === 'ADMIN_TEST' ? ' (test pay-in)' : ''}
              </p>
            )}
          </div>
          <Badge status={r.status} />
        </div>
      </Card>
      <Card className="p-0">
        <ul className="divide-y divide-line">
          {r.items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 p-4">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-accent-strong">{i.ruleSnapshot.priority}</span>
              <div className="min-w-[calc(100%-44px)] flex-1 sm:min-w-0">
                <p className="font-medium sm:truncate">{i.ruleSnapshot.name}</p>
                <p className="text-xs text-muted">
                  {i.ruleSnapshot.method === 'FIXED' ? formatNaira(i.ruleSnapshot.value) : formatPercent(i.ruleSnapshot.value)} → {i.destinationName}
                  {i.transfer?.failureReason ? ` · ${i.transfer.failureReason}` : i.reason ? ` · ${i.reason}` : ''}
                </p>
              </div>
              {i.amountKobo > 0 && (
                <span className="ml-11 text-right sm:ml-0">
                  <span className="block text-[11px] text-muted">{i.status === 'SKIPPED_INSUFFICIENT_FUNDS' ? 'Requested (not paid)' : 'Requested = paid'}</span>
                  <Money kobo={i.amountKobo} className="font-semibold" />
                </span>
              )}
              <Badge status={i.status} />
            </li>
          ))}
        </ul>
      </Card>
      <p className="text-xs text-muted">Bank transfers are confirmed by the bank. A failed transfer returns its money to your salary account and shows as “Transfer returned”.</p>
    </div>
  );
}

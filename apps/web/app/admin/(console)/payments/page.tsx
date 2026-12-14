'use client';
import { formatDate } from '@paysplit/contracts';
import { useState } from 'react';
import useSWR from 'swr';
import { Badge, Card, Empty, LoadError, Money, PageHeader, Pagination, Skeleton } from '@/components/ui';
import { errorMessage, fetcher } from '@/lib/api';
import type { Page } from '@/lib/types';

interface Payment {
  id: string;
  userName: string;
  amountKobo: number;
  source: string;
  senderName: string | null;
  receivedAt: string;
  run: { id: string; status: string } | null;
  autoSplitNote: string | null;
}

export default function Payments() {
  const [page, setPage] = useState(1);
  const { data, error, mutate } = useSWR<Page<Payment>>(`/admin/salary-payments?page=${page}&pageSize=20`, fetcher, { keepPreviousData: true });
  return (
    <div>
      <PageHeader title="Salary payments" sub="Every pay-in, real or test, and whether it was split." />
      <Card>
        {error ? (
          <LoadError message={errorMessage(error)} retry={() => mutate()} />
        ) : !data ? (
          <Skeleton className="h-64" />
        ) : data.items.length ? (
          <>
            <ul className="divide-y divide-line text-sm">
              {data.items.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {p.userName} {p.source === 'ADMIN_TEST' && <Badge tone="info">Test</Badge>}
                    </p>
                    <p className="text-xs text-muted">
                      {formatDate(p.receivedAt, true)} · from {p.senderName ?? 'unknown'}
                      {p.autoSplitNote ? ` · ${p.autoSplitNote}` : ''}
                    </p>
                  </div>
                  <Money kobo={p.amountKobo} className="font-semibold" />
                  {p.run ? <Badge status={p.run.status} /> : <Badge tone="muted">Not split</Badge>}
                </li>
              ))}
            </ul>
            <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />
          </>
        ) : (
          <Empty title="No salary payments yet" body="Use a test pay-in from a user's page to try the flow." />
        )}
      </Card>
    </div>
  );
}

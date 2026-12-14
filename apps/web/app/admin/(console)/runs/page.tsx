'use client';
import { formatDate, RUN_STATUSES } from '@paysplit/contracts';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import useSWR from 'swr';
import { Badge, Card, Empty, LoadError, Money, PageHeader, Pagination, Select, Skeleton } from '@/components/ui';
import { errorMessage, fetcher } from '@/lib/api';
import { human } from '@/lib/labels';
import type { Page, Run } from '@/lib/types';

function Runs() {
  const sp = useSearchParams();
  const [status, setStatus] = useState(sp.get('status') ?? '');
  const [page, setPage] = useState(1);
  const { data, error, mutate } = useSWR<Page<Run>>(`/admin/runs?page=${page}&pageSize=20${status ? `&status=${status}` : ''}`, fetcher, { keepPreviousData: true });
  return (
    <div>
      <PageHeader title="Split runs" />
      <Card>
        <div className="mb-4 max-w-xs">
          <Select label="Status" value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))}>
            <option value="">All</option>
            {RUN_STATUSES.map((s) => (
              <option key={s} value={s}>
                {human(s)}
              </option>
            ))}
          </Select>
        </div>
        {error ? (
          <LoadError message={errorMessage(error)} retry={() => mutate()} />
        ) : !data ? (
          <Skeleton className="h-64" />
        ) : data.items.length ? (
          <>
            <ul className="divide-y divide-line text-sm">
              {data.items.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{r.userName}</p>
                    <p className="text-xs text-muted">
                      {formatDate(r.createdAt, true)} · {r.trigger.toLowerCase()}
                    </p>
                  </div>
                  <span>
                    <Money kobo={r.allocatedKobo} /> / <Money kobo={r.baseKobo} />
                  </span>
                  <Badge status={r.status} />
                </li>
              ))}
            </ul>
            <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />
          </>
        ) : (
          <Empty title="No runs" body="Nothing matches this filter." />
        )}
      </Card>
    </div>
  );
}

export default function P() {
  return (
    <Suspense>
      <Runs />
    </Suspense>
  );
}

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
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const badRange = Boolean(from && to && from > to);
  const qs = new URLSearchParams({ page: String(page), pageSize: '20' });
  if (status) qs.set('status', status);
  if (from) qs.set('from', from);
  if (to && !badRange) qs.set('to', to);
  const { data, error, mutate } = useSWR<Page<Payment>>(`/admin/salary-payments?${qs}`, fetcher, { keepPreviousData: true });
  const input = 'h-[40px] rounded-[10px] border border-[#d0d5dd] bg-white px-[10px] text-[14px]';
  const reset = (fn: (v: string) => void) => (v: string) => (fn(v), setPage(1));
  return (
    <div>
      <PageHeader title="Salary payments" sub="Every pay-in, real or test, and whether it was split." />
      <Card>
        <div role="search" aria-label="Filter salary payments" className="mb-[12px] flex flex-wrap items-end gap-[12px] text-[13px]">
          <label className="flex flex-col gap-[4px]">Split status
            <select className={input} value={status} onChange={(e) => reset(setStatus)(e.target.value)}>
              <option value="">All</option>
              <option value="NOT_SPLIT">Not split</option>
              <option value="PENDING">Split pending</option>
              <option value="SUCCESSFUL">Split successful</option>
              <option value="PARTIALLY_COMPLETED">Partly completed</option>
              <option value="FAILED">Split failed</option>
            </select>
          </label>
          <label className="flex flex-col gap-[4px]">From
            <input type="date" className={input} value={from} max={to || undefined} onChange={(e) => reset(setFrom)(e.target.value)} />
          </label>
          <label className="flex flex-col gap-[4px]">To
            <input type="date" className={input} value={to} min={from || undefined} onChange={(e) => reset(setTo)(e.target.value)} />
          </label>
          {(status || from || to) && <button type="button" onClick={() => { setStatus(''); setFrom(''); setTo(''); setPage(1); }} className="h-[40px] rounded-[10px] border border-[#d0d5dd] px-[12px]">Clear</button>}
          {badRange && <p role="alert" className="text-[#b42318]">The start date is after the end date.</p>}
        </div>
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
          <Empty title={status || from || to ? "No payments match these filters" : "No salary payments yet"} body={status || from || to ? "Try a wider date range or clear the filters." : "Use a test pay-in from a user's page to try the flow."} />
        )}
      </Card>
    </div>
  );
}

'use client';
import { formatDate } from '@paysplit/contracts';
import { useState } from 'react';
import useSWR from 'swr';
import { Card, Empty, LoadError, PageHeader, Pagination, Skeleton } from '@/components/ui';
import { errorMessage, fetcher } from '@/lib/api';
import type { Page } from '@/lib/types';

interface AuditRow {
  id: string;
  action: string;
  entity: string | null;
  entityId: string | null;
  actorEmail: string | null;
  ip: string | null;
  createdAt: string;
}

/** Read-only, newest first. The log is append-only on the server; nothing here can change it. */
export default function AuditLog() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const qs = new URLSearchParams({ page: String(page), pageSize: '25' });
  if (search.trim()) qs.set('search', search.trim());
  const { data, error, mutate } = useSWR<Page<AuditRow>>(`/admin/audit-logs?${qs}`, fetcher, { keepPreviousData: true });
  return (
    <div>
      <PageHeader title="Audit log" sub="Sensitive actions by users and administrators, newest first. Read only." />
      <Card>
        <label className="mb-[12px] flex max-w-[360px] flex-col gap-[4px] text-[13px]">Search by action or actor email
          <input className="h-[40px] rounded-[10px] border border-[#d0d5dd] px-[10px] text-[14px]" value={search} maxLength={100} onChange={(e) => (setSearch(e.target.value), setPage(1))} placeholder="e.g. kyc or admin@example.com" />
        </label>
        {error ? (
          <LoadError message={errorMessage(error)} retry={() => mutate()} />
        ) : !data ? (
          <Skeleton className="h-64" />
        ) : data.items.length ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted"><th className="py-2 pr-3 font-normal">When</th><th className="py-2 pr-3 font-normal">Action</th><th className="py-2 pr-3 font-normal">Actor</th><th className="py-2 pr-3 font-normal">Target</th><th className="py-2 font-normal">IP</th></tr>
                </thead>
                <tbody>
                  {data.items.map((a) => (
                    <tr key={a.id} className="border-t border-line">
                      <td className="whitespace-nowrap py-2 pr-3">{formatDate(a.createdAt, true)}</td>
                      <td className="py-2 pr-3 font-medium">{a.action}</td>
                      <td className="py-2 pr-3">{a.actorEmail ?? 'System'}</td>
                      <td className="py-2 pr-3 text-muted">{a.entity ? `${a.entity}${a.entityId ? ` ${a.entityId.slice(0, 8)}` : ''}` : '-'}</td>
                      <td className="py-2 text-muted">{a.ip ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />
          </>
        ) : (
          <Empty title="No matching entries" body="Nothing has been logged for this search yet." />
        )}
      </Card>
    </div>
  );
}

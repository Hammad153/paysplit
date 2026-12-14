'use client';
import { formatDate } from '@paysplit/contracts';
import clsx from 'clsx';
import Link from 'next/link';
import { useState } from 'react';
import useSWR from 'swr';
import { useToast } from '@/components/feedback';
import { Button, Card, Empty, LoadError, PageHeader, Pagination, Skeleton, Tabs } from '@/components/ui';
import { api, errorMessage, fetcher } from '@/lib/api';
import type { NotificationItem, Page } from '@/lib/types';

export default function Notifications() {
  const toast = useToast();
  const [filter, setFilter] = useState<'all' | 'unread' | 'read'>('all');
  const [page, setPage] = useState(1);
  const { data, error, mutate } = useSWR<Page<NotificationItem> & { unread: number }>(`/notifications?filter=${filter}&page=${page}&pageSize=20`, fetcher);
  const read = async (ids: string[] | 'all') => {
    try {
      await api('/notifications/read', { method: 'POST', body: { ids } });
      mutate();
    } catch (e) {
      toast('bad', errorMessage(e));
    }
  };
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Notifications" actions={data?.unread ? <Button variant="secondary" onClick={() => read('all')}>Mark all as read</Button> : undefined} />
      <div className="mb-4">
        <Tabs value={filter} onChange={(f) => (setFilter(f), setPage(1))} options={[{ value: 'all', label: 'All' }, { value: 'unread', label: 'Unread' }, { value: 'read', label: 'Read' }]} />
      </div>
      {error ? (
        <LoadError message={errorMessage(error)} retry={() => mutate()} />
      ) : !data ? (
        <Skeleton className="h-64" />
      ) : data.items.length ? (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {data.items.map((n) => (
              <li key={n.id} className={clsx('flex gap-3 p-4', !n.readAt && 'bg-accent-soft/40')}>
                <span className={clsx('mt-1.5 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-accent')} aria-label={n.readAt ? undefined : 'Unread'} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{n.title}</p>
                  <p className="text-sm text-muted">{n.body}</p>
                  <p className="mt-1 text-xs text-muted">{formatDate(n.createdAt, true)}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  {n.link && (
                    <Link href={n.link} onClick={() => !n.readAt && read([n.id])} className="text-sm font-medium text-accent-strong">
                      View
                    </Link>
                  )}
                  {!n.readAt && (
                    <button className="text-xs text-muted hover:text-ink" onClick={() => read([n.id])}>
                      Mark read
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <div className="px-4 pb-4">
            <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />
          </div>
        </Card>
      ) : (
        <Empty title="You are all caught up" body="Salary arrivals, splits and transfer updates will show here." />
      )}
    </div>
  );
}

'use client';
import { formatDate, SUPPORT_CATEGORIES, type SupportCategory } from '@paysplit/contracts';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { Panel, td, th } from '@/components/admin-ui';
import { LoadError, PageHeader, Pagination } from '@/components/ui';
import { errorMessage, fetcher } from '@/lib/api';
import type { Page } from '@/lib/types';

/** Messages from Settings → Contact support (feeds the support-contact-rate metric). Off the Figma board. */
interface R { id: string; category: SupportCategory; message: string; createdAt: string; userId: string; userEmail: string; userName: string }
const TOPICS: Record<SupportCategory, string> = { ONBOARDING: 'Onboarding', SALARY_PAYMENTS: 'Salary payments', RULES: 'Rules', TRANSFERS: 'Transfers', OTHER: 'Other' };

export default function Support() {
  const [page, setPage] = useState(1);
  const [cat, setCat] = useState<SupportCategory | ''>('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => (setSearch(q.trim()), setPage(1)), 300);
    return () => clearTimeout(t);
  }, [q]);
  const key = `/admin/support-requests?page=${page}&pageSize=20${cat ? `&category=${cat}` : ''}${search ? `&search=${encodeURIComponent(search)}` : ''}`;
  const { data, error, mutate } = useSWR<Page<R>>(key, fetcher, { keepPreviousData: true });
  return (
    <div>
      <PageHeader title="Support requests" sub="Newest first. Reply from your support mailbox to the user's email." />
      <Panel
        title="Messages"
        search={q}
        onSearch={setQ}
        right={
          <select aria-label="Topic" value={cat} onChange={(e) => (setCat(e.target.value as SupportCategory | ''), setPage(1))} className="h-[40px] rounded-[10px] border border-[#e4e4e4] bg-white px-[10px] text-[16px] md:text-[14px]">
            <option value="">All topics</option>
            {SUPPORT_CATEGORIES.map((c) => <option key={c} value={c}>{TOPICS[c]}</option>)}
          </select>
        }
        footer={data && <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />}
      >
        {error ? (
          <div className="p-[12px]"><LoadError message={errorMessage(error)} retry={() => mutate()} /></div>
        ) : (
          <table className="w-full">
            <thead><tr><th className={th}>From</th><th className={th}>Topic</th><th className={th}>Message</th><th className={th}>Sent</th></tr></thead>
            <tbody>
              {!data ? (
                <tr><td colSpan={4} className={td}><div className="skeleton h-[200px]" /></td></tr>
              ) : data.items.length ? (
                data.items.map((r) => (
                  <tr key={r.id}>
                    <td className={td}><Link href={`/admin/users/${r.userId}`} className="block text-[#33a7f5] underline">{r.userName}</Link><span className="block text-[12px] text-[#7c7c7c]">{r.userEmail}</span></td>
                    <td className={td}>{TOPICS[r.category]}</td>
                    <td className={`${td} min-w-[260px] whitespace-pre-wrap`}>{r.message}</td>
                    <td className={td}>{formatDate(r.createdAt, true)}</td>
                  </tr>
                ))
              ) : (
                <tr><td colSpan={4} className={td}>No support messages{cat || search ? ' match' : ' yet'}.</td></tr>
              )}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}

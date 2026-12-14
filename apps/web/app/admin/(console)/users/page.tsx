'use client';
import { formatDate } from '@paysplit/contracts';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import useSWR from 'swr';
import { AdminTitle, KycText, Panel, Pill, Segment, StatCard, td, th } from '@/components/admin-ui';
import { LoadError, Pagination } from '@/components/ui';
import { errorMessage, fetcher } from '@/lib/api';
import type { Page } from '@/lib/types';

/** Board Manage Users 6464:19586. */
interface AdminUser { id: string; email: string; firstName: string; lastName: string; kycStatus: string; emailVerified: boolean; disabled: boolean; createdAt: string }
interface Stats { users: number; verifiedUsers: number; kycNeedsAttention: number }
type Kyc = 'all' | 'verified' | 'unverified';
const KYC_PARAM: Record<Kyc, string> = { all: '', verified: 'APPROVED', unverified: 'NOT_APPROVED' };

function Users() {
  const sp = useSearchParams();
  const router = useRouter();
  const kyc = (['verified', 'unverified'].includes(sp.get('kyc') ?? '') ? sp.get('kyc') : 'all') as Kyc;
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const t = setTimeout(() => (setQ(search.trim()), setPage(1)), 300);
    return () => clearTimeout(t);
  }, [search]);
  const params = new URLSearchParams({ page: String(page), pageSize: '10', ...(q ? { search: q } : {}), ...(KYC_PARAM[kyc] ? { kycStatus: KYC_PARAM[kyc] } : {}) });
  const { data, error, mutate } = useSWR<Page<AdminUser>>(`/admin/users?${params}`, fetcher, { keepPreviousData: true });
  const { data: s } = useSWR<Stats>('/admin/stats', fetcher);
  const rate = s && s.users ? Math.round((s.verifiedUsers / s.users) * 100) : 0;

  return (
    <div className="pb-[24px]">
      <AdminTitle title="Users" crumbs={[{ label: 'Dashboard', href: '/admin' }, { label: 'Manage Users' }]} />
      <div className="grid gap-[20px] px-[16px] sm:grid-cols-3 md:px-[36px]">
        {!s ? Array.from({ length: 3 }, (_, i) => <div key={i} className="skeleton h-[160px] rounded-[20px]" />) : (
          <>
            <StatCard label="Total Users" value={s.users} sub="Enrolled Employees" />
            <StatCard label="Verified Users" value={s.verifiedUsers} sub={`${rate}% verification rate`} />
            <StatCard label="Pending Verification" value={s.kycNeedsAttention} sub="Pending compliance ID review" />
          </>
        )}
      </div>
      <div className="mx-[8px] mt-[24px] rounded-[32px] border border-[#e4e4e4] bg-white p-[8px] md:mx-[20px] md:p-[16px]">
        <Panel
          title="All Employee"
          search={search}
          onSearch={setSearch}
          right={<Segment value={kyc} options={[['all', 'All'], ['verified', 'Verified'], ['unverified', 'Unverified']]} onChange={(v) => (router.replace(v === 'all' ? '/admin/users' : `/admin/users?kyc=${v}`, { scroll: false }), setPage(1))} />}
          footer={data && data.totalPages > 1 ? <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} /> : <span>Showing {data?.items.length ?? 0} of {data?.total ?? 0} users</span>}
        >
          {error ? <div className="p-[12px]"><LoadError message={errorMessage(error)} retry={() => mutate()} /></div> : (
            <table className="w-full">
              <thead><tr><th className={th}>Employee</th><th className={th}>Date Joined</th><th className={th}>KYC Verification</th><th className={th}>Status</th><th className={`${th} text-right`}>Action</th></tr></thead>
              <tbody>
                {!data ? <tr><td colSpan={5} className={td}><div className="skeleton h-[300px]" /></td></tr> : data.items.length ? data.items.map((u) => (
                  <tr key={u.id}>
                    <td className={td}><span className="block">{u.firstName} {u.lastName}</span><span className="block max-w-[220px] truncate text-[12px] text-[#7c7c7c]">{u.email}</span></td>
                    <td className={td}>{formatDate(u.createdAt, true)}</td>
                    <td className={td}><KycText status={u.kycStatus} />{!u.emailVerified && <span className="block text-[12px] text-[#7c7c7c]">Email not confirmed</span>}</td>
                    <td className={td}>{u.disabled ? <Pill tone="bad">Disabled</Pill> : <Pill tone="ok">Active</Pill>}</td>
                    <td className={td}>
                      <span className="flex items-center justify-end gap-[8px]">
                        {u.kycStatus === 'APPROVED' && !u.disabled && <Link href={`/admin/users/${u.id}#pay-in`} className="flex h-[32px] items-center rounded-[6px] bg-[#33a7f5] px-[10px] text-[14px] text-white">Pay salary</Link>}
                        <Link href={`/admin/users/${u.id}`} aria-label={`View ${u.firstName} ${u.lastName}`} className="flex size-[40px] items-center justify-center"><Image src="/figma/eye.svg" alt="" width={20} height={20} /></Link>
                      </span>
                    </td>
                  </tr>
                )) : <tr><td colSpan={5} className={td}>No users match. Try another search or filter.</td></tr>}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </div>
  );
}

export default function UsersPage() {
  return <Suspense><Users /></Suspense>;
}

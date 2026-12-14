'use client';
import { formatDate, formatNaira } from '@paysplit/contracts';
import { ChevronRight } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import useSWR from 'swr';
import { KycText, Panel, Pill, StatCard, td, th } from '@/components/admin-ui';
import { LoadError } from '@/components/ui';
import { errorMessage, fetcher } from '@/lib/api';
import { useMe } from '@/lib/session';
import type { Page } from '@/lib/types';

/** Board Admin Overview 6464:17770. */
interface Stats { users: number; verifiedUsers: number; unverifiedUsers: number; kycNeedsAttention: number; salaryReceivedKobo: number; runsNeedAttention: number; eventErrors: number }
interface U { id: string; email: string; firstName: string; lastName: string; kycStatus: string; disabled: boolean; createdAt: string }
interface P { id: string; userName: string; amountKobo: number; source: string; receivedAt: string; run: { status: string } | null }
const TZ = 'Africa/Lagos';
const naira = (k: number) => formatNaira(k).replace(/\.00$/, '');
const runTone = (s?: string) => (!s ? 'muted' : s === 'COMPLETED' ? 'ok' : s.includes('FAIL') ? 'bad' : 'warn') as 'ok' | 'bad' | 'warn' | 'muted';
const runWord = (s?: string) => (!s ? 'Not split' : s === 'COMPLETED' ? 'Completed' : s === 'PARTIALLY_COMPLETED' ? 'Part done' : s.includes('FAIL') ? 'Failed' : 'In progress');

export default function AdminHome() {
  const { me } = useMe();
  const [qu, setQu] = useState('');
  const [qp, setQp] = useState('');
  const { data: s, error, mutate } = useSWR<Stats>('/admin/stats', fetcher, { refreshInterval: 30_000 });
  const users = useSWR<Page<U>>(`/admin/users?page=1&pageSize=7${qu ? `&search=${encodeURIComponent(qu)}` : ''}`, fetcher, { keepPreviousData: true });
  const pays = useSWR<Page<P>>(`/admin/salary-payments?page=1&pageSize=7${qp ? `&search=${encodeURIComponent(qp)}` : ''}`, fetcher, { keepPreviousData: true });
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', hour12: false }).format(now));
  const greet = hour < 12 ? 'Good Morning' : hour < 17 ? 'Good Afternoon' : 'Good Evening';
  const [wd, ...rest] = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(now).split(', ');
  const rate = s && s.users ? Math.round((s.verifiedUsers / s.users) * 100) : 0;

  return (
    <div className="pb-[24px]">
      <div className="px-[16px] py-[20px] md:px-[52px]">
        <h1 className="text-[28px] text-black md:text-[38px]">{greet}, {me.firstName}!</h1>
        <p className="mt-[4px] text-[16px] text-[#555653]"><span className="font-medium text-black">{wd},</span> {rest.join(', ')}</p>
      </div>
      {error ? (
        <div className="px-[16px]"><LoadError message={errorMessage(error)} retry={() => mutate()} /></div>
      ) : (
        <div className="grid gap-[20px] px-[16px] sm:grid-cols-2 md:px-[36px] lg:grid-cols-3 xl:grid-cols-5">
          {!s ? (
            Array.from({ length: 5 }, (_, i) => <div key={i} className="skeleton h-[160px] rounded-[20px]" />)
          ) : (
            <>
              <StatCard label="Total Users" value={s.users} sub="Enrolled Employees" href="/admin/users" extra={<span className="text-[#33a7f5] underline">Browse/view all</span>} />
              <StatCard label="Verified Users" value={s.verifiedUsers} sub={`${rate}% verification rate`} href="/admin/users?kyc=verified" />
              <StatCard label="Unverified Users" value={s.unverifiedUsers} sub="Not yet verified" href="/admin/users?kyc=unverified" />
              <StatCard label="Pending Verification" value={s.kycNeedsAttention} sub="Pending compliance ID review" href="/admin/users?kyc=unverified" />
              <StatCard label="Total Salary Paid" value={naira(s.salaryReceivedKobo)} sub="received into salary accounts" href="/admin/payments" />
            </>
          )}
        </div>
      )}
      {s && (s.runsNeedAttention > 0 || s.eventErrors > 0) && (
        <p role="status" className="mx-[16px] mt-[16px] rounded-[12px] border border-[#fda29b] bg-[#fef3f2] px-[14px] py-[10px] text-[14px] text-[#b42318] md:mx-[36px]">
          {s.runsNeedAttention > 0 && <Link href="/admin/runs?status=PARTIALLY_COMPLETED" className="underline">{s.runsNeedAttention} split run{s.runsNeedAttention > 1 ? 's' : ''} need attention.</Link>} {s.eventErrors > 0 && `${s.eventErrors} provider event${s.eventErrors > 1 ? 's' : ''} failed to process.`}
        </p>
      )}
      {/* Off the board: one row of links to the operations pages the PRD and scope ask for. */}
      <nav aria-label="Operations" className="mx-[16px] mt-[16px] grid grid-cols-2 gap-[8px] sm:flex sm:flex-wrap md:mx-[36px]">
        {([
          ['/admin/metrics', 'Success metrics'],
          ['/admin/reconciliation', 'Reconciliation'],
          ['/admin/support', 'Support requests'],
          ['/admin/runs', 'Split runs'],
          ['/admin/payments', 'Salary payments'],
        ] as const).map(([href, label], i, all) => (
          <Link key={href} href={href} className={`flex h-[44px] items-center justify-center gap-[4px] rounded-[10px] border border-[#e4e4e4] bg-white px-[14px] text-[14px] text-[#171918] ${i === all.length - 1 && all.length % 2 ? 'col-span-2' : ''}`}>
            {label} <ChevronRight className="size-[16px]" />
          </Link>
        ))}
      </nav>
      <div className="mx-[8px] mt-[24px] grid gap-[16px] rounded-[32px] border border-[#e4e4e4] bg-white p-[8px] md:mx-[20px] md:p-[16px] xl:grid-cols-2">
        <Panel title="Recent Users" search={qu} onSearch={setQu} footer={<>
          <span>Showing {users.data?.items.length ?? 0} of {users.data?.total ?? 0} users</span>
          <Link href="/admin/users" className="flex items-center gap-[4px] text-[#33a7f5]">View Full List <ChevronRight className="size-[16px]" /></Link>
        </>}>
          {users.error ? <div className="p-[12px]"><LoadError message={errorMessage(users.error)} retry={() => users.mutate()} /></div> : (
            <table className="w-full">
              <thead><tr><th className={th}>Employee</th><th className={th}>Joined</th><th className={th}>Verification</th><th className={th}>Status</th><th className={th}>Action</th></tr></thead>
              <tbody>
                {!users.data ? <tr><td colSpan={5} className={td}><div className="skeleton h-[200px]" /></td></tr> : users.data.items.length ? users.data.items.map((u) => (
                  <tr key={u.id}>
                    <td className={td}><span className="block">{u.firstName} {u.lastName}</span><span className="block text-[12px] text-[#7c7c7c]">{u.email}</span></td>
                    <td className={td}>{formatDate(u.createdAt)}</td>
                    <td className={td}><KycText status={u.kycStatus} /></td>
                    <td className={td}>{u.disabled ? <Pill tone="bad">Disabled</Pill> : <Pill tone="ok">Active</Pill>}</td>
                    <td className={td}><Link href={`/admin/users/${u.id}`} aria-label={`View ${u.firstName} ${u.lastName}`} className="flex size-[40px] items-center justify-center"><Image src="/figma/eye.svg" alt="" width={20} height={20} /></Link></td>
                  </tr>
                )) : <tr><td colSpan={5} className={td}>No users match.</td></tr>}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel title="Recent Salary payment" search={qp} onSearch={setQp} footer={<>
          <span>Showing {pays.data?.items.length ?? 0} of {pays.data?.total ?? 0} payments</span>
          <Link href="/admin/payments" className="flex items-center gap-[4px] text-[#33a7f5]">View Full Ledger <ChevronRight className="size-[16px]" /></Link>
        </>}>
          {pays.error ? <div className="p-[12px]"><LoadError message={errorMessage(pays.error)} retry={() => pays.mutate()} /></div> : (
            <table className="w-full">
              <thead><tr><th className={th}>Employee</th><th className={th}>Received</th><th className={th}>Split</th><th className={th}>Amount</th></tr></thead>
              <tbody>
                {!pays.data ? <tr><td colSpan={4} className={td}><div className="skeleton h-[200px]" /></td></tr> : pays.data.items.length ? pays.data.items.map((p) => (
                  <tr key={p.id}>
                    <td className={td}>{p.userName} {p.source === 'ADMIN_TEST' && <Pill tone="muted">Test</Pill>}</td>
                    <td className={td}>{formatDate(p.receivedAt)}</td>
                    <td className={td}><Pill tone={runTone(p.run?.status)}>{runWord(p.run?.status)}</Pill></td>
                    <td className={`${td} text-[#33a7f5] tabular-nums`}>+{naira(p.amountKobo)}</td>
                  </tr>
                )) : <tr><td colSpan={4} className={td}>No salary payments yet.</td></tr>}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </div>
  );
}

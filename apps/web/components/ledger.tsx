'use client';
import { formatNaira } from '@paysplit/contracts';
import clsx from 'clsx';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { errorMessage, fetcher } from '@/lib/api';
import { catLabel } from '@/lib/categories';
import type { Activity, Page } from '@/lib/types';

/** Figma "Transaction history" panel (dashboard 6003:23263, transactions 6049:27749). One table for both screens. */
type Tab = 'ALL' | 'SPLIT_TO_WALLET' | 'SPLIT_TO_BENEFICIARY' | 'in' | 'out';

const tone = (t: Activity) =>
  t.kind === 'SPLIT_TO_WALLET' ? '#33a7f5' : t.direction === 'in' ? '#11b01e' : '#e65d48';

const STATUS: Record<string, { bg: string; fg: string; label: string }> = {
  SUCCESS: { bg: '#eef5f0', fg: '#589e67', label: 'Success' },
  FAILED: { bg: '#f7eded', fg: '#af4b4b', label: 'Failed' },
  PENDING: { bg: '#fff6e5', fg: '#b7791f', label: 'Pending' },
  RETRYING: { bg: '#fff6e5', fg: '#b7791f', label: 'Retrying' },
};

const dateTime = (iso: string) => {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Lagos', month: 'short', day: 'numeric', year: 'numeric' }).format(d);
  const time = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Lagos', hour: 'numeric', minute: '2-digit', hour12: true }).format(d).replace(' ', '');
  return { day, time };
};

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? STATUS.PENDING!;
  return (
    <span className="inline-flex h-[25px] items-center rounded-[20px] px-[6px] text-[12px] font-medium" style={{ background: s.bg, color: s.fg }}>
      {s.label}
    </span>
  );
}

export function LedgerPanel({
  title,
  pageSize,
  tabs,
  showReference,
  withTime,
  footer,
  scope,
  mode = 'kind',
  hideTabs,
  advancedFilters,
  onFilterChange,
}: {
  title: string;
  pageSize: number;
  tabs: [string, string, string];
  showReference?: boolean;
  withTime?: boolean;
  footer: 'link' | 'pager';
  /** Fixed filter, e.g. one wallet (`walletId`) or beneficiary (`beneficiaryId`). */
  scope?: Record<string, string>;
  /** Tabs filter by kind (wallet / beneficiary) or by direction (money in / out). */
  mode?: 'kind' | 'direction';
  hideTabs?: boolean;
  /** Adds status and date-range filters (Transactions page). */
  advancedFilters?: boolean;
  /** Reports the active filters (without paging) so exports can use the same selection. */
  onFilterChange?: (filters: URLSearchParams) => void;
}) {
  const [tab, setTab] = useState<Tab>('ALL');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const badRange = !!from && !!to && from > to;
  useEffect(() => {
    const t = setTimeout(() => (setSearch(q.trim()), setPage(1)), 300);
    return () => clearTimeout(t);
  }, [q]);
  const qs = new URLSearchParams({ ...scope, page: String(page), pageSize: String(pageSize) });
  if (tab !== 'ALL') qs.set(mode === 'kind' ? 'kind' : 'direction', tab);
  if (search) qs.set('search', search);
  if (advancedFilters) {
    if (status) qs.set('status', status);
    if (from) qs.set('from', from);
    if (to && !badRange) qs.set('to', to);
  }
  const filterKey = [...qs.entries()].filter(([k]) => k !== 'page' && k !== 'pageSize').map(([k, v]) => `${k}=${v}`).join('&');
  useEffect(() => {
    onFilterChange?.(new URLSearchParams(filterKey));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);
  // SWR keys by URL, so a slower stale answer never overwrites the current filter.
  const { data, error, isLoading, mutate } = useSWR<Page<Activity>>(`/transactions?${qs}`, fetcher, { keepPreviousData: true });

  const tabList: [Tab, string][] = mode === 'kind' ? [['ALL', tabs[0]], ['SPLIT_TO_WALLET', tabs[1]], ['SPLIT_TO_BENEFICIARY', tabs[2]]] : [['ALL', tabs[0]], ['in', tabs[1]], ['out', tabs[2]]];
  const cols = showReference ? 'grid-cols-[14px_1.15fr_1.15fr_0.8fr_0.85fr_0.5fr_0.7fr_18px]' : 'grid-cols-[14px_253px_117px_94px_95px_1fr_18px]';

  return (
    <section className="flex flex-col gap-[10px] rounded-[24px] border border-[#e4e4e4] bg-[#f9f9f9] p-[8px]">
      <div className="flex flex-wrap items-center gap-[12px] px-[16px] py-[4px] md:py-0">
        <h2 className="min-w-0 flex-1 text-[18px] leading-[22px] text-[#171918]">{title}</h2>
        <label className="flex h-[40px] w-full items-center gap-[12px] rounded-[12px] border border-[#e4e4e4] bg-white/0 px-[14px] sm:w-[146px]">
          <Image src="/figma/search-20.svg" alt="" width={20} height={20} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search activity" className="min-w-0 flex-1 bg-transparent text-[16px] text-[#171918] outline-none placeholder:text-[#7c7c7c] md:text-[14px]" />
        </label>
        {!hideTabs && <div role="tablist" className="grid h-[40px] w-full grid-cols-3 rounded-[12px] border border-[#e4e4e4] bg-[#e4e4e4]/[.27] p-[2px] sm:flex sm:w-auto">
          {tabList.map(([v, l]) => (
            <button key={v} role="tab" aria-selected={tab === v} onClick={() => (setTab(v), setPage(1))} className={clsx('rounded-[10px] px-[8px] text-[14px] text-black', tab === v && 'bg-white')}>
              {l}
            </button>
          ))}
        </div>}
      </div>

      {advancedFilters && (
        <div className="flex flex-wrap items-end gap-[12px] px-[16px]" role="group" aria-label="Filter transactions">
          <label className="flex flex-col gap-[4px] text-[12px] text-[#555653]">
            Status
            <select value={status} onChange={(e) => (setStatus(e.target.value), setPage(1))} className="h-[40px] rounded-[12px] border border-[#e4e4e4] bg-white px-[10px] text-[14px] text-[#171918]">
              <option value="">All statuses</option>
              <option value="SUCCESS">Success</option>
              <option value="PENDING">Pending</option>
              <option value="RETRYING">Retrying</option>
              <option value="FAILED">Failed</option>
            </select>
          </label>
          <label className="flex flex-col gap-[4px] text-[12px] text-[#555653]">
            From
            <input type="date" value={from} max={to || undefined} onChange={(e) => (setFrom(e.target.value), setPage(1))} className="h-[40px] rounded-[12px] border border-[#e4e4e4] bg-white px-[10px] text-[14px] text-[#171918]" />
          </label>
          <label className="flex flex-col gap-[4px] text-[12px] text-[#555653]">
            To
            <input type="date" value={to} min={from || undefined} onChange={(e) => (setTo(e.target.value), setPage(1))} className="h-[40px] rounded-[12px] border border-[#e4e4e4] bg-white px-[10px] text-[14px] text-[#171918]" />
          </label>
          {(status || from || to) && (
            <button type="button" onClick={() => (setStatus(''), setFrom(''), setTo(''), setPage(1))} className="h-[40px] rounded-[12px] border border-[#e4e4e4] px-[14px] text-[14px]">
              Clear filters
            </button>
          )}
          {badRange && <p role="alert" className="basis-full text-[13px] text-[#af4b4b]">The start date is after the end date.</p>}
        </div>
      )}

      <div className="overflow-hidden rounded-[20px] border border-[#e4e4e4] bg-white">
        <div className={clsx('hidden h-[46px] items-center gap-[28px] border-b border-[#e4e4e4] px-[14px] text-[12px] text-[#555653] lg:grid', cols)}>
          <span className="size-[14px] rounded-[3px] border border-[#e4e4e4]" aria-hidden />
          {showReference && <span>Reference</span>}
          <span className="text-[13px]">{showReference ? 'Destination' : 'Destination / Rule'}</span>
          <span>Category</span>
          <span>Date</span>
          <span>Status</span>
          <span>Amount</span>
          <span />
        </div>
        {error ? (
          <div className="flex flex-col items-center gap-[8px] px-[16px] py-[32px] text-center">
            <p className="text-[14px] text-[#171918]">{errorMessage(error)}</p>
            <button onClick={() => mutate()} className="h-[44px] rounded-[12px] border border-[#e4e4e4] px-[16px] text-[14px]">
              Try again
            </button>
          </div>
        ) : !data && isLoading ? (
          <div className="space-y-[1px]" aria-busy>
            {Array.from({ length: Math.min(pageSize, 5) }, (_, i) => (
              <div key={i} className="skeleton h-[50px]" />
            ))}
          </div>
        ) : !data?.items.length ? (
          <div className="flex flex-col items-center justify-center gap-[6px] px-[16px] py-[46px] text-center">
            <p className="text-[20px] text-black">{search || tab !== 'ALL' || status || from || to ? 'Nothing matches' : 'No activity yet'}</p>
            <p className="text-[14px] text-black">{search || tab !== 'ALL' || status || from || to ? 'Try other filters or a different search.' : 'Activities will be displayed here.'}</p>
          </div>
        ) : (
          <ul className={clsx(isLoading && 'opacity-60')}>
            {data.items.map((t) => {
              const c = tone(t);
              const { day, time } = dateTime(t.createdAt);
              return (
                <li key={t.id} className="border-b border-[#e4e4e4] last:border-0">
                  <Link href={`/transactions/${t.id}`} className={clsx('flex min-h-[56px] items-center gap-[12px] px-[14px] hover:bg-[#fbfdff] lg:grid lg:min-h-[50px] lg:gap-[28px]', cols)}>
                    <span className="hidden size-[14px] rounded-[3px] border border-[#e4e4e4] lg:block" aria-hidden />
                    {showReference && <span className="hidden truncate text-[14px] text-[#171918] lg:block">{t.reference}</span>}
                    <span className="flex min-w-0 flex-1 items-center gap-[14px]">
                      <span className="flex size-[20px] shrink-0 items-center justify-center rounded-[3px]" style={{ background: `${c}0d` }}>
                        <span className="size-[14px]" style={{ background: c, mask: 'url(/figma/row-wallet.svg) center/contain no-repeat', WebkitMask: 'url(/figma/row-wallet.svg) center/contain no-repeat' }} />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] text-[#171918]">{t.counterpartyName}</span>
                        <span className="block text-[12px] text-[#555653] lg:hidden">
                          {day} · {STATUS[t.status]?.label ?? t.status}
                        </span>
                      </span>
                    </span>
                    <span className="hidden lg:block">
                      <span className="inline-flex h-[27px] items-center rounded-[8px] border border-[#e4e4e4] bg-[#f9f9f9] px-[12px] text-[14px] text-black">{catLabel(t.category)}</span>
                    </span>
                    <span className="hidden text-[14px] text-[#171918] lg:block">
                      {day}
                      {withTime && <> | {time}</>}
                    </span>
                    <span className="hidden lg:block">
                      <StatusBadge status={t.status} />
                    </span>
                    <span className="ml-auto text-[14px] font-medium tabular-nums lg:ml-0" style={{ color: c }}>
                      {formatNaira(t.direction === 'in' ? t.amountKobo : -t.amountKobo, { sign: true }).replace(/\.00$/, '')}
                    </span>
                    <Image src="/figma/chev-right-18.svg" alt="" width={18} height={18} />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex min-h-[30px] flex-wrap items-center justify-between gap-[8px] px-[10px] py-[6px]">
        <p className="text-[14px] text-[#7c7c7c]">{data ? `Showing ${data.items.length} of ${data.total.toLocaleString('en-NG')} activity entries` : ' '}</p>
        {footer === 'link' ? (
          <Link href="/transactions" className="flex min-h-[44px] items-center gap-[4px] text-[14px] text-[#33a7f5] md:min-h-0">
            View Full Ledger <Image src="/figma/chev-right-blue.svg" alt="" width={18} height={18} />
          </Link>
        ) : (
          data && data.totalPages > 1 && <Pager page={page} total={data.totalPages} onPage={setPage} />
        )}
      </div>
    </section>
  );
}

function Pager({ page, total, onPage }: { page: number; total: number; onPage: (p: number) => void }) {
  const nums = [...new Set([1, page - 1, page, page + 1, total].filter((n) => n >= 1 && n <= total))].sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  nums.forEach((n, i) => (i && n - (nums[i - 1] ?? n) > 1 && out.push('…'), out.push(n)));
  return (
    <nav aria-label="Pages" className="flex items-center gap-[4px]">
      <button disabled={page === 1} onClick={() => onPage(page - 1)} aria-label="Previous page" className="flex size-[33px] items-center justify-center rounded-full disabled:opacity-30">
        <Image src="/figma/chev-right-18.svg" alt="" width={18} height={18} className="rotate-180" />
      </button>
      {out.map((n, i) =>
        n === '…' ? (
          <span key={`e${i}`} className="w-[33px] text-center text-[14px]">…</span>
        ) : (
          <button key={n} onClick={() => onPage(n)} aria-current={n === page ? 'page' : undefined} className={clsx('size-[33px] rounded-full text-[14px]', n === page ? 'bg-black text-white' : 'text-[#171918]')}>
            {n}
          </button>
        ),
      )}
      <button disabled={page === total} onClick={() => onPage(page + 1)} aria-label="Next page" className="flex size-[33px] items-center justify-center rounded-full bg-[#f1f1f1] disabled:opacity-30">
        <Image src="/figma/chev-right-18.svg" alt="" width={18} height={18} />
      </button>
    </nav>
  );
}

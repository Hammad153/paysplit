'use client';
import clsx from 'clsx';
import { ChevronRight } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import type { ReactNode } from 'react';

/** Shared admin board pieces: page title + crumbs, the soft-blue stat card, the white panel with a search box. */
export function AdminTitle({ title, crumbs }: { title: string; crumbs: { label: string; href?: string }[] }) {
  return (
    <div className="flex flex-col gap-[8px] px-[16px] py-[20px] md:px-[36px]">
      <h1 className="text-[24px] text-black">{title}</h1>
      <p className="flex flex-wrap gap-[8px] text-[14px]">
        {crumbs.map((c, i) => (
          <span key={c.label} className="flex gap-[8px]">
            {i > 0 && <span className="text-[#bec2cc]">/</span>}
            {c.href ? <Link href={c.href} className="text-[#33a7f5]">{c.label}</Link> : <span className="text-[#727a90]">{c.label}</span>}
          </span>
        ))}
      </p>
    </div>
  );
}

export function StatCard({ label, value, sub, href, extra }: { label: string; value: ReactNode; sub?: ReactNode; href?: string; extra?: ReactNode }) {
  const body = (
    <div className="flex h-full min-h-[160px] flex-col rounded-[20px] p-[20px]" style={{ background: 'linear-gradient(180deg,#eaf6ff,rgba(234,246,255,0))' }}>
      <p className="flex items-center justify-between text-[16px] text-[#171918]">
        {label} <ChevronRight className="size-[20px]" />
      </p>
      <p className="mt-auto text-[32px] font-medium text-[#171918] tabular-nums">{value}</p>
      <p className="flex items-center justify-between gap-[8px] text-[14px] text-[#555653]">
        <span>{sub}</span>
        {extra}
      </p>
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function Panel({ title, search, onSearch, right, children, footer }: { title: string; search?: string; onSearch?: (v: string) => void; right?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="rounded-[24px] border border-[#e4e4e4] bg-[#f9f9f9] p-[8px]">
      <div className="flex flex-wrap items-center gap-[12px] px-[16px] py-[8px]">
        <h2 className="mr-auto text-[18px] text-[#171918]">{title}</h2>
        {onSearch && (
          <label className="flex h-[40px] items-center gap-[8px] rounded-[10px] border border-[#e4e4e4] bg-white px-[12px]">
            <Image src="/figma/search.svg" alt="" width={18} height={18} />
            <input aria-label={`Search ${title}`} value={search} onChange={(e) => onSearch(e.target.value)} placeholder="Search" className="w-[110px] bg-transparent text-[16px] outline-none md:text-[14px]" />
          </label>
        )}
        {right}
      </div>
      <div className="overflow-x-auto rounded-[16px] border border-[#e4e4e4] bg-white">{children}</div>
      {footer && <div className="flex flex-wrap items-center justify-between gap-[8px] px-[12px] py-[12px] text-[14px] text-[#555653]">{footer}</div>}
    </section>
  );
}

export function Segment<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="flex rounded-[10px] border border-[#e4e4e4] bg-white p-[3px]">
      {options.map(([k, l]) => (
        <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)} className={clsx('h-[34px] rounded-[8px] px-[10px] text-[14px]', value === k ? 'bg-[#f5f5f5] font-medium text-[#171918]' : 'text-[#344054]')}>
          {l}
        </button>
      ))}
    </div>
  );
}

export const th = 'whitespace-nowrap px-[12px] py-[14px] text-left text-[13px] font-normal text-[#344054]';
export const td = 'whitespace-nowrap border-t border-[#e4e4e4] px-[12px] py-[12px] text-[14px] text-[#171918]';

export function KycText({ status }: { status: string }) {
  const ok = status === 'APPROVED';
  return <span className={ok ? 'text-[#0f9523]' : status === 'REJECTED' ? 'text-[#d92d20]' : 'text-[#b54708]'}>{ok ? 'Verified' : status === 'PENDING_REVIEW' ? 'Pending review' : status === 'REJECTED' ? 'Rejected' : 'Unverified'}</span>;
}

export function Pill({ tone, children }: { tone: 'ok' | 'bad' | 'warn' | 'muted'; children: ReactNode }) {
  const c = { ok: 'bg-[#ecfdf3] text-[#0f9523]', bad: 'bg-[#fef3f2] text-[#d92d20]', warn: 'bg-[#fffaeb] text-[#b54708]', muted: 'bg-[#f2f4f7] text-[#475467]' }[tone];
  return <span className={clsx('rounded-[6px] px-[6px] py-[2px] text-[12px]', c)}>{children}</span>;
}

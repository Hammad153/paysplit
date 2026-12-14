'use client';
import { BENEFICIARY_CATEGORIES, beneficiarySchema, formatNaira, WALLET_CATEGORIES, WALLET_COLORS, walletSchema, walletWithdrawSchema, type WalletColor } from '@paysplit/contracts';
import clsx from 'clsx';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import useSWR from 'swr';
import { api, ApiError, errorMessage, fetcher, newIdempotencyKey } from '@/lib/api';
import { catLabel } from '@/lib/categories';
import type { Beneficiary, Wallet } from '@/lib/types';
import { useForm } from '@/lib/use-form';
import { WALLET_TONE, walletIcon } from '@/lib/wallet-tone';
import { useConfirm, useToast } from './feedback';
import { LedgerPanel } from './ledger';

/** Figma "My Wallet" section 6170:44875: lists 6049:28190 / 6239:54200, details 6451:13405 / 6451:14445, modals 6170:45279 / 6245:55671. */

type RuleLite = { id: string; method: 'FIXED' | 'PERCENT'; value: number; status: string; updatedAt?: string; createdAt: string };
type WalletDetail = Wallet & { rules: RuleLite[]; totalAllocatedKobo: number; totalMovedBackKobo: number };
type BeneficiaryDetail = Beneficiary & { rules: RuleLite[]; totalSentKobo: number };

const naira = (k: number) => formatNaira(k).replace(/\.00$/, '');
const shortDate = (iso: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Lagos', ...opts }).format(new Date(iso));
const ruleValue = (r: RuleLite) => (r.method === 'PERCENT' ? `${(r.value / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}%` : naira(r.value));
const field = 'h-[60px] w-full rounded-[12px] border border-[#d0d5dd] bg-white px-[14px] text-[16px] text-[#101828] outline-none placeholder:text-[#667085] focus:border-[#33a7f5]';
const label = 'mb-[8px] block text-[14px] font-medium text-[#344054]';

function Crumbs({ trail }: { trail: [string, string?][] }) {
  return (
    <div className="px-[12px] py-[20px] md:px-[36px]">
      <h1 className="text-[24px] leading-[29px] text-[#171918]">Destinations</h1>
      <p className="mt-[12px] flex flex-wrap gap-[8px] text-[14px]">
        {trail.map(([t, href], i) => (
          <span key={t} className="flex gap-[8px]">
            {i > 0 && <span className="text-[#c1c1c1]">/</span>}
            {href ? (
              <Link href={href} className="text-[#33a7f5]">
                {t}
              </Link>
            ) : (
              <span className="text-[#7c7c7c]">{t}</span>
            )}
          </span>
        ))}
      </p>
    </div>
  );
}

const Shell = ({ children }: { children: ReactNode }) => <div className="mx-[12px] mb-[20px] flex flex-col gap-[16px] rounded-[32px] border border-[#e4e4e4] bg-white p-[8px] md:mx-[20px] md:p-[16px]">{children}</div>;

export function Progress({ pct }: { pct: number }) {
  return (
    <div className="relative h-[26px] rounded-[6px] bg-[#ededed]">
      <div className="h-full rounded-[6px]" style={{ width: `${pct}%`, background: 'repeating-linear-gradient(-45deg,#111 0 5px,#2b2b2b 5px 10px)' }} />
      <span className="absolute top-1/2 size-[40px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-[#bdbdbd] shadow-[inset_-6px_-6px_12px_rgba(0,0,0,0.18)]" style={{ left: `clamp(20px, ${pct}%, calc(100% - 20px))`, background: 'radial-gradient(circle at 35% 35%,#fff,#d9d9d9 60%,#9a9a9a)' }} aria-hidden />
    </div>
  );
}

// ---------------- list ----------------

export function DestinationsHome() {
  const params = useSearchParams();
  const router = useRouter();
  const tab = params.get('tab') === 'beneficiary' ? 'beneficiary' : 'wallets';
  const open = params.get('new');
  const go = (q: Record<string, string>) => router.replace(`/destinations?${new URLSearchParams(q)}`, { scroll: false });
  const close = () => go(tab === 'beneficiary' ? { tab } : {});

  return (
    <div>
      <div>
      <Crumbs trail={[['Dashboard', '/dashboard'], ['Destinations']]} />
      <Shell>
        <div className="flex flex-wrap items-center justify-between gap-[12px] px-[0px] md:px-[16px]">
          <div role="tablist" className="grid h-[48px] w-full grid-cols-2 rounded-[12px] bg-[#f5f5f5] p-[4px] sm:flex sm:w-auto">
            {(
              [
                ['wallets', 'Wallets'],
                ['beneficiary', 'Beneficiary'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} role="tab" aria-selected={tab === v} onClick={() => go(v === 'wallets' ? {} : { tab: v })} className={clsx('rounded-[10px] px-[12px] text-[16px]', tab === v ? 'bg-[#e9e9e9] text-[#171918]' : 'text-[#7c7c7c]')}>
                {l}
              </button>
            ))}
          </div>
          <button onClick={() => go({ ...(tab === 'beneficiary' ? { tab } : {}), new: tab === 'wallets' ? 'wallet' : 'beneficiary' })} className="flex h-[44px] w-full items-center justify-center gap-[8px] rounded-[8px] bg-[#33a7f5] px-[16px] text-[16px] text-white sm:w-auto">
            <Image src="/figma/plus-16.svg" alt="" width={16} height={16} /> {tab === 'wallets' ? 'Create Wallet' : 'Add beneficiary'}
          </button>
        </div>
        {tab === 'wallets' ? (
          <>
            <WalletCards onCreate={() => go({ new: 'wallet' })} />
            <LedgerPanel title="All Wallet Activity" pageSize={10} tabs={['All', 'Money in', 'Money out']} scope={{ kind: 'SPLIT_TO_WALLET' }} mode="direction" showReference withTime footer="pager" />
          </>
        ) : (
          <BeneficiaryTable onAdd={() => go({ tab, new: 'beneficiary' })} />
        )}
      </Shell>
      </div>
      {open === 'wallet' && <WalletModal onClose={close} />}
      {open === 'beneficiary' && <BeneficiaryModal onClose={close} />}
    </div>
  );
}

/**
 * Three wallet cards sit in a row like the board. From the fourth on, the row becomes a swipeable rail
 * (three visible on desktop, two on tablet, one on phone) with previous/next buttons.
 */
function CardRail({ slide, children }: { slide: boolean; children: ReactNode }) {
  const rail = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  const update = () => {
    const el = rail.current;
    if (el) setEdge({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  };
  useEffect(update, [slide, children]);
  if (!slide) return <div className="grid gap-[16px] md:grid-cols-2 xl:grid-cols-3">{children}</div>;
  const step = (dir: 1 | -1) => {
    const el = rail.current;
    const card = el?.firstElementChild as HTMLElement | null;
    if (el && card) el.scrollBy({ left: dir * (card.offsetWidth + 16), behavior: 'smooth' });
  };
  const arrow = 'flex size-[44px] items-center justify-center rounded-full border border-[#e4e4e4] bg-white text-[20px] text-[#171918] disabled:opacity-30';
  return (
    <div className="flex flex-col gap-[12px]">
      <div ref={rail} onScroll={update} className="flex snap-x snap-mandatory gap-[16px] overflow-x-auto pb-[4px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {children}
      </div>
      <div className="flex justify-end gap-[8px]">
        <button type="button" aria-label="Previous wallets" disabled={edge.start} onClick={() => step(-1)} className={arrow}>‹</button>
        <button type="button" aria-label="Next wallets" disabled={edge.end} onClick={() => step(1)} className={arrow}>›</button>
      </div>
    </div>
  );
}

function WalletCards({ onCreate }: { onCreate: () => void }) {
  const { data, error, mutate } = useSWR<Wallet[]>('/wallets', fetcher);
  if (error) return <Retry message={errorMessage(error)} retry={() => mutate()} />;
  if (!data) return <div className="grid gap-[16px] md:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[282px] rounded-[24px]" />)}</div>;
  if (!data.length)
    return (
      <div className="flex flex-col items-center gap-[8px] rounded-[24px] border border-dashed border-[#d0d5dd] px-[16px] py-[48px] text-center">
        <p className="text-[20px] text-black">No wallets yet</p>
        <p className="max-w-[360px] text-[14px] text-[#555653]">Create a wallet for a goal (rent, emergencies, a trip) and point a split rule at it.</p>
        <button onClick={onCreate} className="mt-[8px] h-[44px] rounded-[8px] bg-[#33a7f5] px-[16px] text-[16px] text-white">
          Create Wallet
        </button>
      </div>
    );
  const slide = data.length > 3;
  return (
    <CardRail slide={slide}>
      {data.map((w) => {
        const t = WALLET_TONE[w.color ?? 'GREEN'];
        const pct = w.targetKobo ? Math.min(100, Math.round((w.balanceKobo / w.targetKobo) * 100)) : null;
        return (
          <article key={w.id} className={clsx('flex h-[282px] flex-col rounded-[24px] px-[30px] pb-[24px] pt-[30px]', slide && 'shrink-0 snap-start basis-full md:basis-[calc((100%-16px)/2)] xl:basis-[calc((100%-32px)/3)]')} style={{ background: `linear-gradient(180deg, ${t.soft}, #fff)` }}>
            <div className="flex items-start gap-[10px]">
              <span className="flex size-[52px] shrink-0 items-center justify-center rounded-[8px]" style={{ background: t.tile }}>
                <Image src={walletIcon(w.category)} alt="" width={32} height={32} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[18px] font-medium text-[#171918]">{w.name}</span>
                <span className="block text-[13px] text-[#555653]">{catLabel(w.category)}</span>
              </span>
              <span className="shrink-0 text-[clamp(20px,2.2vw,30px)] text-[#171918] tabular-nums">{naira(w.balanceKobo)}</span>
            </div>
            <div className="mt-[40px] h-[60px]">
              {pct !== null ? (
                <>
                  <p className="mb-[8px] flex justify-between text-[12px]">
                    <span className="text-[#555653]">Target: {naira(w.targetKobo!)}</span>
                    <span className="font-semibold text-black">{pct}%</span>
                  </p>
                  <Progress pct={pct} />
                </>
              ) : (
                <p className="pt-[20px] text-[12px] text-[#555653]">No target set</p>
              )}
            </div>
            <div className="mt-auto flex items-center justify-between border-t border-dashed border-[#e4e4e4] pt-[24px] text-[14px]">
              <span className="text-[#7c7c7c]">
                Created:&nbsp; {shortDate(w.createdAt, { month: 'short', day: 'numeric', year: 'numeric' }).replace(',', '')}
              </span>
              <Link href={`/destinations/wallets/${w.id}`} className="flex min-h-[44px] items-center gap-[6px] text-[12px] font-medium text-black">
                View wallet <Image src="/figma/arrow-right.svg" alt="" width={14} height={14} />
              </Link>
            </div>
          </article>
        );
      })}
    </CardRail>
  );
}

function BeneficiaryTable({ onAdd }: { onAdd: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<'ALL' | 'ACTIVE' | 'PAUSED'>('ALL');
  const { data, error, mutate } = useSWR<Beneficiary[]>('/beneficiaries', fetcher);
  const { data: rules } = useSWR<{ destinationId: string; status: string }[]>('/rules', fetcher);
  const { data: dash } = useSWR<{ nextSalaryDate: string | null }>('/dashboard', fetcher);
  const active = (id: string) => !!rules?.some((r) => r.destinationId === id && r.status === 'ACTIVE');
  const rows = (data ?? []).filter((b) => (!q || `${b.name} ${b.bankName} ${b.accountLast4}`.toLowerCase().includes(q.toLowerCase())) && (filter === 'ALL' || (filter === 'ACTIVE') === active(b.id)));
  const cols = 'md:grid md:grid-cols-[14px_1.2fr_1fr_0.9fr_0.9fr_0.9fr_96px] md:gap-[28px]';

  async function remove(b: Beneficiary) {
    if (!(await confirm({ title: 'Remove this beneficiary?', body: 'Past transfers stay on record. Rules that pay them must be deleted first.', fields: [{ label: 'Name', value: b.name }, { label: 'Bank', value: `${b.bankName} •••• ${b.accountLast4}` }], confirmLabel: 'Remove', danger: true }))) return;
    try {
      await api(`/beneficiaries/${b.id}`, { method: 'DELETE' });
      toast('ok', 'Beneficiary removed');
      mutate();
    } catch (e) {
      toast('bad', errorMessage(e));
    }
  }

  return (
    <section className="flex flex-col gap-[10px] rounded-[24px] border border-[#e4e4e4] bg-[#f9f9f9] p-[8px]">
      <div className="flex flex-wrap items-center gap-[12px] px-[16px] py-[4px]">
        <h2 className="min-w-0 flex-1 text-[18px] text-[#171918]">All Beneficiary</h2>
        <label className="flex h-[40px] w-full items-center gap-[12px] rounded-[12px] border border-[#e4e4e4] px-[14px] sm:w-[146px]">
          <Image src="/figma/search-20.svg" alt="" width={20} height={20} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search beneficiaries" className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-[#7c7c7c] md:text-[14px]" />
        </label>
        <div role="tablist" className="grid h-[40px] w-full grid-cols-3 rounded-[12px] border border-[#e4e4e4] bg-[#e4e4e4]/[.27] p-[2px] sm:flex sm:w-auto">
          {(['ALL', 'ACTIVE', 'PAUSED'] as const).map((v) => (
            <button key={v} role="tab" aria-selected={filter === v} onClick={() => setFilter(v)} className={clsx('rounded-[10px] px-[8px] text-[14px] text-black', filter === v && 'bg-white')}>
              {catLabel(v)}
            </button>
          ))}
        </div>
      </div>
      <div className="overflow-hidden rounded-[20px] border border-[#e4e4e4] bg-white">
        <div className={clsx('hidden h-[46px] items-center border-b border-[#e4e4e4] px-[14px] text-[12px] text-[#555653]', cols)}>
          <span className="size-[14px] rounded-[3px] border border-[#e4e4e4]" aria-hidden />
          <span>Recipient / Entity</span>
          <span>Bank Name</span>
          <span>Account Number</span>
          <span>Category</span>
          <span>Next split</span>
          <span className="text-right">Action</span>
        </div>
        {error ? (
          <Retry message={errorMessage(error)} retry={() => mutate()} />
        ) : !data ? (
          <div className="space-y-[1px]">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[50px]" />)}</div>
        ) : !rows.length ? (
          <div className="flex flex-col items-center gap-[6px] px-[16px] py-[46px] text-center">
            <p className="text-[20px] text-black">{data.length ? 'Nothing matches' : 'No beneficiaries yet'}</p>
            <p className="text-[14px] text-black">{data.length ? 'Try another search or filter.' : 'Add a bank account you pay every month: family, landlord, utilities.'}</p>
            {!data.length && (
              <button onClick={onAdd} className="mt-[8px] h-[44px] rounded-[8px] bg-[#33a7f5] px-[16px] text-[16px] text-white">
                Add beneficiary
              </button>
            )}
          </div>
        ) : (
          <ul>
            {rows.map((b) => (
              <li key={b.id} className={clsx('flex min-h-[56px] items-center gap-[12px] border-b border-[#e4e4e4] px-[14px] text-[14px] text-[#171918] last:border-0 md:min-h-[50px]', cols)}>
                <span className="hidden size-[14px] rounded-[3px] border border-[#e4e4e4] md:block" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{b.name}</span>
                  <span className="block text-[12px] text-[#555653] md:hidden">
                    {b.bankName} · *****{b.accountLast4}
                  </span>
                </span>
                <span className="hidden truncate md:block">{b.bankName}</span>
                <span className="hidden md:block">*****{b.accountLast4}</span>
                <span className="hidden md:block">
                  <span className="inline-flex h-[27px] items-center rounded-[8px] border border-[#e4e4e4] bg-[#f9f9f9] px-[12px]">{catLabel(b.category)}</span>
                </span>
                <span className="hidden font-medium md:block">{active(b.id) && dash?.nextSalaryDate ? shortDate(dash.nextSalaryDate, { month: 'short', day: 'numeric' }) : 'Paused'}</span>
                <span className="flex items-center justify-end">
                  <Link href={`/destinations/beneficiaries/${b.id}`} aria-label={`View ${b.name}`} className="flex size-[44px] items-center justify-center md:size-[32px]">
                    <Image src="/figma/eye.svg" alt="" width={20} height={20} />
                  </Link>
                  <Link href={`/destinations/beneficiaries/${b.id}?edit=1`} aria-label={`Edit ${b.name}`} className="flex size-[44px] items-center justify-center md:size-[32px]">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#344054" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M11 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5" />
                      <path d="M17.5 2.5a2.1 2.1 0 0 1 3 3L12 14l-4 1 1-4 8.5-8.5z" />
                    </svg>
                  </Link>
                  <button onClick={() => remove(b)} aria-label={`Remove ${b.name}`} className="flex size-[44px] items-center justify-center md:size-[32px]">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#e5383b" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" />
                    </svg>
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="px-[10px] py-[6px] text-[14px] text-[#7c7c7c]">{data ? `Showing ${rows.length} of ${data.length} beneficiar${data.length === 1 ? 'y' : 'ies'}` : ' '}</p>
    </section>
  );
}

// ---------------- details ----------------

function Stat({ title, value, sub, href }: { title: string; value: string; sub: string; href?: string }) {
  const body = (
    <>
      <span className="flex items-center justify-between text-[16px] text-[#171918]">
        {title} {href && <Image src="/figma/chev-right-18.svg" alt="" width={18} height={18} />}
      </span>
      <span className="mt-[40px] block text-[clamp(24px,2.4vw,32px)] font-semibold text-[#171918] tabular-nums">{value}</span>
      <span className="block text-[14px] text-[#555653]">{sub}</span>
    </>
  );
  const cls = 'block rounded-[20px] bg-[linear-gradient(180deg,#eaf6ff,#fff)] px-[20px] py-[20px]';
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

function BackTitle({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-[12px] md:px-[16px]">
      <Link href="/destinations" aria-label="Back to destinations" className="flex size-[44px] items-center justify-center">
        <Image src="/figma/arrow-left.svg" alt="" width={24} height={24} />
      </Link>
      <h2 className="min-w-0 flex-1 truncate text-[20px] text-[#171918]">{title}</h2>
      {actions}
    </div>
  );
}

function RuleCard({ rule, href, stacked }: { rule?: RuleLite; href: string; stacked?: boolean }) {
  const when = rule ? shortDate(rule.updatedAt ?? rule.createdAt, { month: 'short', day: 'numeric', year: 'numeric' }).replace(/ (\d+),/, ', $1') : null;
  return (
    <div className={clsx('rounded-[16px] border border-[#e4e4e4] bg-white px-[16px] py-[16px]', stacked ? 'space-y-[12px]' : 'flex flex-wrap items-center gap-[16px]')}>
      <div className="flex-1">
        <p className="text-[14px] text-[#555653]">Allocation Method{stacked ? ' & ' : '/'}Value</p>
        <p className="mt-[6px] text-[18px] font-semibold text-[#171918]">{rule ? ruleValue(rule) : 'No rule yet'}</p>
      </div>
      {!stacked && when && <p className="text-[14px] text-[#7c7c7c]">Last Modified: {when}</p>}
      <Link href={href} className={clsx('flex h-[40px] items-center justify-center gap-[8px] rounded-[8px] border border-[#33a7f5] px-[14px] text-[14px] text-[#33a7f5]', stacked && 'w-full')}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#33a7f5" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" />
        </svg>
        {rule ? 'Reconfigure Rule' : 'Create Rule'}
      </Link>
      {stacked && when && <p className="text-[14px] text-[#7c7c7c]">Last Modified: {when}</p>}
    </div>
  );
}








export function WalletDetailScreen({ id }: { id: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const { data: w, error, mutate } = useSWR<WalletDetail>(`/wallets/${id}`, fetcher);
  const modal = params.get('modal');
  const setModal = (m: string | null) => router.replace(m ? `/destinations/wallets/${id}?modal=${m}` : `/destinations/wallets/${id}`, { scroll: false });

  if (error instanceof ApiError && error.status === 404) return <Gone what="wallet" />;
  return (
    <div>
      <div>
      <Crumbs trail={[['Dashboard', '/dashboard'], ['Destinations', '/destinations'], [w?.name ?? 'Wallet']]} />
      <Shell>
        {error ? (
          <Retry message={errorMessage(error)} retry={() => mutate()} />
        ) : !w ? (
          <div className="skeleton h-[380px] rounded-[24px]" />
        ) : (
          <>
            <BackTitle
              title={w.name}
              actions={
                <div className="grid w-full grid-cols-2 gap-[12px] sm:flex sm:w-auto">
                  <button onClick={() => setModal('edit')} className="flex h-[44px] items-center justify-center gap-[8px] px-[12px] text-[16px] text-[#171918]">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#171918" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
                    </svg>
                    Edit Wallet
                  </button>
                  <button onClick={() => setModal('move')} disabled={!w.balanceKobo} className="flex h-[44px] items-center justify-center gap-[8px] rounded-[8px] bg-[#33a7f5] px-[16px] text-[16px] text-white disabled:opacity-50">
                    <Image src="/figma/row-wallet.svg" alt="" width={18} height={18} className="brightness-0 invert" /> Move
                  </button>
                </div>
              }
            />
            <div className="grid gap-[16px] sm:grid-cols-2 xl:grid-cols-4">
              <Stat title="Available Balance" value={naira(w.balanceKobo)} sub="Available in wallet" />
              <Stat title="Total Allocated" value={naira(w.totalAllocatedKobo)} sub="Cumulative salary split" />
              <Stat title="Total Moved back" value={naira(w.totalMovedBackKobo)} sub="Transferred to main salary" />
              <div className="rounded-[20px] bg-[linear-gradient(180deg,#eaf6ff,#fff)] px-[20px] py-[20px]">
                <p className="text-[16px] text-[#171918]">Goal Progress Target</p>
                {w.targetKobo ? (
                  <>
                    <p className="mb-[8px] mt-[42px] flex justify-between text-[12px]">
                      <span className="text-[#555653]">Target: {naira(w.targetKobo)}</span>
                      <span className="font-semibold">{Math.min(100, Math.round((w.balanceKobo / w.targetKobo) * 100))}%</span>
                    </p>
                    <Progress pct={Math.min(100, Math.round((w.balanceKobo / w.targetKobo) * 100))} />
                  </>
                ) : (
                  <p className="mt-[42px] text-[14px] text-[#555653]">No target set. Add one from Edit Wallet.</p>
                )}
              </div>
            </div>
            <h3 className="px-[4px] pt-[8px] text-[18px] text-[#171918] md:px-[20px]">Linked Rule</h3>
            <RuleCard rule={w.rules[0]} href={w.rules[0] ? `/rules?edit=${w.rules[0].id}` : `/rules?new=1&wallet=${w.id}`} />
            <LedgerPanel title="Wallet Transaction History" pageSize={10} tabs={['All', 'Allocated', 'Moved']} scope={{ walletId: w.id }} mode="direction" showReference withTime footer="pager" />
          </>
        )}
      </Shell>
      </div>
      {w && modal === 'edit' && <WalletModal initial={w} onClose={() => setModal(null)} onSaved={() => mutate()} />}
      {w && modal === 'move' && <MoveModal wallet={w} onClose={() => setModal(null)} onMoved={() => mutate()} />}
    </div>
  );
}

export function BeneficiaryDetailScreen({ id }: { id: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const { data: b, error, mutate } = useSWR<BeneficiaryDetail>(`/beneficiaries/${id}`, fetcher);
  if (error instanceof ApiError && error.status === 404) return <Gone what="beneficiary" />;
  return (
    <div>
      <div>
      <Crumbs trail={[['Dashboard', '/dashboard'], ['Destinations', '/destinations?tab=beneficiary'], [b?.name ?? 'Beneficiary']]} />
      <Shell>
        {error ? (
          <Retry message={errorMessage(error)} retry={() => mutate()} />
        ) : !b ? (
          <div className="skeleton h-[380px] rounded-[24px]" />
        ) : (
          <>
            <BackTitle title={b.name} />
            <div className="grid gap-[16px] lg:grid-cols-[420px_1fr]">
              <div className="flex flex-col gap-[16px] rounded-[24px] border border-[#e4e4e4] bg-[#f9f9f9] p-[8px]">
                <div className="rounded-[20px] bg-[linear-gradient(180deg,#eaf6ff,#f9f9f9)] px-[20px] pb-[8px] pt-[20px]">
                  <p className="text-[16px] text-[#171918]">Total Allocated</p>
                  <p className="mt-[40px] text-[32px] font-semibold text-[#171918] tabular-nums">{naira(b.totalSentKobo)}</p>
                  <p className="text-[14px] text-[#555653]">Cumulative salary split</p>
                  <p className="mt-[40px] text-[18px] text-[#171918]">Linked Rule</p>
                </div>
                <RuleCard rule={b.rules[0]} href={b.rules[0] ? `/rules?edit=${b.rules[0].id}` : `/rules?new=1&beneficiary=${b.id}`} stacked />
                <div className="space-y-[16px] rounded-[16px] border border-[#e4e4e4] bg-white px-[16px] py-[20px]">
                  <div className="flex items-start justify-between">
                    <span>
                      <span className="block text-[14px] text-[#7c7c7c]">Account Number:</span>
                      <span className="block text-[clamp(28px,3vw,40px)] text-black tabular-nums">{b.accountNumber}</span>
                    </span>
                    <button aria-label="Copy account number" className="flex size-[44px] items-center justify-center" onClick={() => api<{ accountNumber: string }>(`/beneficiaries/${b.id}/account-number`).then((r) => navigator.clipboard.writeText(r.accountNumber)).then(() => toast('ok', 'Account number copied'), () => toast('bad', 'Could not copy the account number.'))}>
                      <span className="relative size-[20px]">
                        <span className="absolute right-0 top-0 size-[14px] rounded-[4px] bg-black" />
                        <span className="absolute bottom-0 left-0 size-[14px] rounded-[4px] border-2 border-white bg-black" />
                      </span>
                    </button>
                  </div>
                  {(
                    [
                      ['Account Name:', b.accountName],
                      ['Bank Name:', b.bankName],
                      ['Category', catLabel(b.category)],
                      ['Narration:', b.narration ?? 'None'],
                    ] as const
                  ).map(([k, v]) => (
                    <p key={k}>
                      <span className="block text-[14px] text-[#7c7c7c]">{k}</span>
                      <span className="block text-[16px] text-black">{v}</span>
                    </p>
                  ))}
                </div>
              </div>
              <LedgerPanel title="Transfer History" pageSize={10} tabs={['All', 'Wallet', 'Beneficiary']} scope={{ beneficiaryId: b.id }} showReference footer="pager" hideTabs />
            </div>
          </>
        )}
      </Shell>
      </div>
      {b && params.get('edit') && <BeneficiaryModal initial={b} onClose={() => router.replace(`/destinations/beneficiaries/${id}`, { scroll: false })} onSaved={() => mutate()} />}
    </div>
  );
}

function Gone({ what }: { what: string }) {
  return (
    <div className="mx-auto mt-[48px] max-w-[400px] rounded-[20px] border border-[#e4e4e4] bg-white p-[24px] text-center">
      <p className="text-[18px] text-[#171918]">This {what} was not found</p>
      <p className="mt-[4px] text-[14px] text-[#555653]">It may have been removed, or the link is wrong.</p>
      <Link href="/destinations" className="mt-[16px] inline-flex h-[44px] items-center rounded-[8px] bg-[#33a7f5] px-[16px] text-[16px] text-white">
        Back to destinations
      </Link>
    </div>
  );
}

function Retry({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-[8px] px-[16px] py-[32px] text-center">
      <p className="text-[14px] text-[#171918]">{message}</p>
      <button onClick={retry} className="h-[44px] rounded-[12px] border border-[#e4e4e4] px-[16px] text-[14px]">
        Try again
      </button>
    </div>
  );
}

// ---------------- modals ----------------

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('input,select,button')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => (document.removeEventListener('keydown', onKey), prev?.focus());
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-[12px]">
      <button aria-label="Close" onClick={onClose} className="fixed inset-0 bg-black/40 backdrop-blur-[2px]" />
      <div ref={box} role="dialog" aria-modal="true" aria-label={title} className="relative max-h-[92dvh] w-full max-w-[678px] overflow-y-auto rounded-t-[24px] bg-white md:rounded-[24px]">
        <div className="relative flex items-center justify-center bg-[linear-gradient(180deg,#ececec,#fff)] px-[56px] pb-[20px] pt-[40px]">
          <h2 className="text-center text-[22px] font-semibold text-[#101828] md:text-[26px]">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="absolute right-[16px] top-[36px] flex size-[44px] items-center justify-center">
            <Image src="/figma/x-close.svg" alt="" width={24} height={24} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Actions({ busy, primary, secondary, onSecondary, disabled }: { busy: boolean; primary: string; secondary: string; onSecondary: () => void; disabled?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-[12px] border-t border-[#e4e4e4] px-[24px] py-[24px]">
      <button type="button" onClick={onSecondary} className="h-[60px] rounded-[12px] border border-[#d0d5dd] text-[16px] text-[#344054]">
        {secondary}
      </button>
      <button type="submit" disabled={busy || disabled} className="h-[60px] rounded-[12px] bg-[#33a7f5] text-[16px] text-white disabled:opacity-60">
        {busy ? 'Saving…' : primary}
      </button>
    </div>
  );
}

const Err = ({ msg }: { msg?: string }) => (msg ? <p className="mt-[6px] text-[14px] text-[#d92d20]">{msg}</p> : null);

export function WalletModal({ initial, onClose, onSaved }: { initial?: Wallet; onClose: () => void; onSaved?: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const f = useForm(walletSchema);
  const { mutate } = useSWR<Wallet[]>('/wallets', fetcher);
  const [v, setV] = useState({ name: initial?.name ?? '', category: initial?.category ?? 'EMERGENCY', color: (initial?.color ?? 'GREEN') as WalletColor, target: initial?.targetKobo ? String(initial.targetKobo / 100) : '', noTarget: initial ? !initial.targetKobo : false, description: initial?.description ?? '' });

  async function save(thenRule: boolean) {
    const targetKobo = v.noTarget || !v.target ? null : Math.round(Number(v.target.replace(/[,\s]/g, '')) * 100);
    const w = await f.submit({ name: v.name, category: v.category, color: v.color, targetKobo: targetKobo === null || Number.isFinite(targetKobo) ? targetKobo : NaN, description: v.description.trim() || null }, (d) => api<Wallet>(initial ? `/wallets/${initial.id}` : '/wallets', { method: initial ? 'PATCH' : 'POST', body: d }));
    if (w === undefined) return;
    toast('ok', initial ? 'Wallet updated' : 'Wallet created');
    mutate();
    onSaved?.();
    if (thenRule && w) router.push(`/rules?new=1&wallet=${w.id}`);
    else onClose();
  }

  return (
    <Modal title={initial ? 'Edit Wallet' : 'Create New Wallet'} onClose={onClose}>
      <form noValidate onSubmit={(e) => (e.preventDefault(), save(!initial))}>
        <div className="grid gap-[20px] px-[24px] pb-[24px] md:grid-cols-2">
          {f.error && <p className="rounded-[8px] bg-[#fef3f2] px-[12px] py-[10px] text-[14px] text-[#b42318] md:col-span-2">{f.error}</p>}
          <div>
            <label htmlFor="w-name" className={label}>
              Wallet Name *
            </label>
            <input id="w-name" className={field} placeholder="e.g Children school fees" maxLength={60} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
            <Err msg={f.fieldErrors.name} />
          </div>
          <div>
            <label htmlFor="w-cat" className={label}>
              Select Category
            </label>
            <select id="w-cat" className={field} value={v.category} onChange={(e) => setV({ ...v, category: e.target.value as Wallet['category'] })}>
              {WALLET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {catLabel(c)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="w-target" className={label}>
              Budget Target Amount (₦)
            </label>
            <input id="w-target" className={field} inputMode="decimal" placeholder="e.g ₦1,500,000" disabled={v.noTarget} value={v.target} onChange={(e) => setV({ ...v, target: e.target.value.replace(/[^\d.,]/g, '') })} />
            <Err msg={f.fieldErrors.targetKobo} />
            <label className="mt-[12px] flex min-h-[24px] items-center gap-[8px] text-[14px] text-[#344054]">
              <input type="checkbox" className="size-[16px] rounded-[4px]" checked={v.noTarget} onChange={(e) => setV({ ...v, noTarget: e.target.checked })} /> No Targeted Amount
            </label>
          </div>
          <div className="md:col-span-2">
            <label htmlFor="w-desc" className={label}>
              Description (optional)
            </label>
            <input id="w-desc" className={field} maxLength={500} placeholder="e.g. Money set aside for next term" value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} />
            <Err msg={f.fieldErrors.description} />
          </div>
          <div>
            <label htmlFor="w-color" className={label}>
              Accent Color
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-[14px] top-1/2 size-[24px] -translate-y-1/2 rounded-full" style={{ background: WALLET_TONE[v.color].tile }} />
              <select id="w-color" className={clsx(field, 'pl-[52px]')} value={v.color} onChange={(e) => setV({ ...v, color: e.target.value as WalletColor })}>
                {WALLET_COLORS.map((c) => (
                  <option key={c} value={c}>
                    {catLabel(c)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
        {initial ? (
          <Actions busy={f.busy} primary="Save" secondary="Cancel" onSecondary={onClose} />
        ) : (
          // Board: "Save" keeps the wallet, "Create Rule" saves it and opens the rule form for it.
          <Actions busy={f.busy} primary="Create Rule" secondary="Save" onSecondary={() => save(false)} />
        )}
      </form>
    </Modal>
  );
}

export function BeneficiaryModal({ initial, onClose, onSaved }: { initial?: Beneficiary; onClose: () => void; onSaved?: () => void }) {
  const toast = useToast();
  const router = useRouter();
  const f = useForm(initial ? beneficiarySchema.partial() : beneficiarySchema);
  const { mutate } = useSWR<Beneficiary[]>('/beneficiaries', fetcher);
  const { data: banks, error: banksErr, mutate: retryBanks } = useSWR<{ code: string; name: string }[]>(initial ? null : '/banks', fetcher);
  const [v, setV] = useState({ bankCode: initial?.bankCode ?? '', accountNumber: '', category: initial?.category ?? 'FAMILY', narration: initial?.narration ?? '' });
  const [resolved, setResolved] = useState<string | null>(initial?.accountName ?? null);
  const [resolving, setResolving] = useState(false);
  const [resolveErr, setResolveErr] = useState<string | null>(null);
  const seq = useRef(0);

  async function resolve(bankCode: string, accountNumber: string) {
    setResolved(null);
    setResolveErr(null);
    if (!bankCode || !/^\d{10}$/.test(accountNumber)) return;
    const n = ++seq.current;
    setResolving(true);
    try {
      const r = await api<{ accountName: string }>('/beneficiaries/resolve', { method: 'POST', body: { bankCode, accountNumber } });
      if (n === seq.current) setResolved(r.accountName);
    } catch (e) {
      if (n === seq.current) setResolveErr(errorMessage(e));
    } finally {
      if (n === seq.current) setResolving(false);
    }
  }

  async function save(thenRule: boolean) {
    const body = initial ? { category: v.category, narration: v.narration || null } : { name: resolved ?? '', bankCode: v.bankCode, accountNumber: v.accountNumber, category: v.category, narration: v.narration || null };
    const b = await f.submit(body, (d) => api<Beneficiary>(initial ? `/beneficiaries/${initial.id}` : '/beneficiaries', { method: initial ? 'PATCH' : 'POST', body: d }));
    if (b === undefined) return;
    toast('ok', initial ? 'Beneficiary updated' : 'Beneficiary added');
    mutate();
    onSaved?.();
    if (thenRule && b) router.push(`/rules?new=1&beneficiary=${b.id}`);
    else onClose();
  }

  return (
    <Modal title={initial ? 'Edit Beneficiary' : 'Add Recipient/Beneficiary'} onClose={onClose}>
      <form noValidate onSubmit={(e) => (e.preventDefault(), save(!initial))}>
        <div className="grid gap-[20px] px-[24px] pb-[24px] md:grid-cols-2">
          {f.error && <p className="rounded-[8px] bg-[#fef3f2] px-[12px] py-[10px] text-[14px] text-[#b42318] md:col-span-2">{f.error}</p>}
          <div className="md:col-span-2">
            <label htmlFor="b-bank" className={label}>
              Bank Name *
            </label>
            {initial ? (
              <input id="b-bank" className={field} value={initial.bankName} disabled />
            ) : (
              <select id="b-bank" className={field} value={v.bankCode} disabled={!banks} onChange={(e) => (setV({ ...v, bankCode: e.target.value }), resolve(e.target.value, v.accountNumber))}>
                <option value="">{banks ? 'e.g Access bank' : banksErr ? 'Could not load banks' : 'Loading banks…'}</option>
                {banks?.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
            {banksErr && (
              <button type="button" onClick={() => retryBanks()} className="mt-[6px] text-[14px] text-[#33a7f5]">
                Could not load banks. Try again
              </button>
            )}
            <Err msg={f.fieldErrors.bankCode} />
          </div>
          <div>
            <label htmlFor="b-acct" className={label}>
              Account &nbsp;Number (10 Digits)
            </label>
            <input
              id="b-acct"
              className={field}
              inputMode="numeric"
              maxLength={10}
              placeholder="e.g 1234567898"
              disabled={!!initial}
              value={v.accountNumber}
              onChange={(e) => {
                const n = e.target.value.replace(/\D/g, '');
                setV({ ...v, accountNumber: n });
                if (n.length === 10) resolve(v.bankCode, n);
                else setResolved(null);
              }}
            />
            {resolving ? (
              <p className="mt-[8px] text-[14px] text-[#667085]">Checking the account name…</p>
            ) : resolved ? (
              <p className="mt-[8px] flex items-center gap-[6px] text-[14px] text-[#079455]">
                {resolved} <Image src="/figma/tick-green.svg" alt="Confirmed" width={16} height={16} />
              </p>
            ) : (
              <Err msg={f.fieldErrors.accountNumber ?? resolveErr ?? undefined} />
            )}
          </div>
          <div>
            <label htmlFor="b-cat" className={label}>
              Select Category
            </label>
            <select id="b-cat" className={field} value={v.category} onChange={(e) => setV({ ...v, category: e.target.value as Beneficiary['category'] })}>
              {BENEFICIARY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {catLabel(c)}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label htmlFor="b-note" className={label}>
              Payment Narration / Reference Note (optional)
            </label>
            <input id="b-note" className={field} maxLength={100} placeholder="e.g., payment for rent" value={v.narration} onChange={(e) => setV({ ...v, narration: e.target.value })} />
            <Err msg={f.fieldErrors.narration} />
          </div>
        </div>
        {initial ? (
          <Actions busy={f.busy} primary="Save" secondary="Cancel" onSecondary={onClose} />
        ) : (
          <Actions busy={f.busy} primary="Create Rule" secondary="Save" onSecondary={() => save(false)} disabled={!resolved} />
        )}
      </form>
    </Modal>
  );
}

/** Not on the board as its own frame: built from the board's modal parts (D26). */
function MoveModal({ wallet, onClose, onMoved }: { wallet: Wallet; onClose: () => void; onMoved: () => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const f = useForm(walletWithdrawSchema);
  const [amount, setAmount] = useState('');
  const kobo = amount ? Math.round(Number(amount.replace(/[,\s]/g, '')) * 100) : null;
  // One key per amount: a double click or a retry after a network drop replays instead of moving twice.
  const key = useRef<{ kobo: number | null; value: string } | null>(null);
  return (
    <Modal title="Move to Salary Account" onClose={onClose}>
      <form
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (kobo && kobo > 0 && kobo <= wallet.balanceKobo && !(await confirm({ title: 'Move money to your salary account?', fields: [{ label: 'From', value: wallet.name }, { label: 'Amount', value: formatNaira(kobo) }], confirmLabel: 'Move money' }))) return;
          if (key.current?.kobo !== kobo) key.current = { kobo, value: newIdempotencyKey() };
          const idem = key.current.value;
          const ok = await f.submit({ amountKobo: kobo }, (d) => api(`/wallets/${wallet.id}/withdraw`, { method: 'POST', body: d, headers: { 'Idempotency-Key': idem } }));
          if (ok === undefined) return;
          toast('ok', `${formatNaira(kobo!)} moved to your salary account`);
          onMoved();
          onClose();
        }}
      >
        <div className="space-y-[12px] px-[24px] pb-[24px]">
          {f.error && <p className="rounded-[8px] bg-[#fef3f2] px-[12px] py-[10px] text-[14px] text-[#b42318]">{f.error}</p>}
          <label htmlFor="m-amt" className={label}>
            Amount (₦)
          </label>
          <input id="m-amt" className={field} inputMode="decimal" placeholder="e.g ₦50,000" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} />
          <Err msg={f.fieldErrors.amountKobo} />
          <p className="text-[14px] text-[#667085]">Available: {formatNaira(wallet.balanceKobo)}. It lands in your salary account instantly.</p>
        </div>
        <Actions busy={f.busy} primary="Move" secondary="Cancel" onSecondary={onClose} />
      </form>
    </Modal>
  );
}

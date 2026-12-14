'use client';
import { formatNaira, previewPlan, previewRule, ruleSchema } from '@paysplit/contracts';
import clsx from 'clsx';
import { Play } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import useSWR from 'swr';
import { api, errorMessage, fetcher } from '@/lib/api';
import { useMe } from '@/lib/session';
import type { Beneficiary, Rule, Wallet } from '@/lib/types';
import { useForm } from '@/lib/use-form';
import { catLabel } from '@/lib/categories';
import type { Page } from '@/lib/types';
import { useConfirm, useToast } from './feedback';

/** Board Split Rules: web 6057:29667 + create 6170:42046; phone 6334:11769, details 6501:16077, create 6579:11908. */
type R = Rule & { allocatedThisMonthKobo: number };
type Filter = 'ALL' | 'ACTIVE' | 'PAUSED' | 'DRAFT';
const naira = (k: number) => formatNaira(k).replace(/\.00$/, '');
const TZ = 'Africa/Lagos';
const method = (r: Pick<Rule, 'method' | 'value'>) => (r.method === 'FIXED' ? naira(r.value) : `${(r.value / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}%`);
const created = (iso: string) => {
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, ...o }).format(new Date(iso));
  return `${f({ month: 'short', day: 'numeric', year: 'numeric' })} | ${f({ hour: '2-digit', minute: '2-digit', hour12: true }).replace(' ', '')}`;
};
/** Segment colours in board order; repeat when there are more rules. */
const SEG = ['#33a7f5', '#33f5f1', '#121212', '#0c466d', '#0f3795', '#33a7f5'];
const byFilter = (r: Rule, f: Filter) => f === 'ALL' || r.status === f;

function useRules() {
  const rules = useSWR<R[]>('/rules', fetcher);
  const { data: dash } = useSWR<{ lastSalaryKobo: number; salaryBalanceKobo: number; salaryCycle: { status: string; expectedDate: string; nextExpectedDate: string } }>('/dashboard', fetcher);
  const base = dash?.lastSalaryKobo ?? 0;
  const available = dash?.salaryBalanceKobo ?? 0;
  const active = (rules.data ?? []).filter((r) => r.status === 'ACTIVE');
  // Same ordering, rounding and skip rules as the server, so what is shown here is what a run would do.
  const plan = previewPlan(base, active);
  const lineById = new Map(plan.lines.map((l) => [l.id, l]));
  const segs = active
    .filter((r) => lineById.get(r.id)?.status === 'ALLOCATE')
    .map((r, i) => ({ r, amount: lineById.get(r.id)!.allocatedKobo, color: SEG[i % SEG.length]! }));
  const total = plan.totalAllocatedKobo;
  return { ...rules, base, available, cycle: dash?.salaryCycle, plan, active, segs, total, left: plan.remainingKobo, pct: base ? Math.min(100, Math.round((total / base) * 100)) : 0 };
}

function useActions(mutate: () => void) {
  const toast = useToast();
  const confirm = useConfirm();
  const { me } = useMe();
  const verified = me.kycStatus === 'APPROVED';
  return {
    verified,
    async act(r: Rule, action: 'activate' | 'pause' | 'delete') {
      if (action === 'activate' && !verified) return toast('bad', 'Verify your identity first. Rules can only run once onboarding is complete.');
      const ok = await confirm(
        action === 'delete'
          ? { title: 'Delete this rule?', body: 'Past splits made by it stay on record.', fields: [{ label: 'Rule', value: r.name }], confirmLabel: 'Delete rule', danger: true }
          : action === 'pause'
            ? { title: 'Pause this rule?', body: 'It will not take money from your next salary until you resume it.', fields: [{ label: 'Rule', value: r.name }], confirmLabel: 'Pause rule' }
            : { title: 'Resume this rule?', body: 'From your next salary, PaySplit will move this money automatically.', fields: [{ label: 'Rule', value: r.name }, { label: 'Amount', value: method(r) }, { label: 'To', value: r.destinationName }], confirmLabel: 'Resume rule' },
      );
      if (!ok) return false;
      try {
        await api(action === 'delete' ? `/rules/${r.id}` : `/rules/${r.id}/${action}`, { method: action === 'delete' ? 'DELETE' : 'POST' });
        toast('ok', action === 'delete' ? 'Rule deleted' : action === 'pause' ? 'Rule paused' : 'Rule is running again');
        mutate();
        return true;
      } catch (e) {
        toast('bad', errorMessage(e));
        return false;
      }
    },
  };
}

export function RulesScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const data = useRules();
  const { act, verified } = useActions(() => data.mutate());
  const [filter, setFilter] = useState<Filter>('ALL');
  const [q, setQ] = useState('');
  const editId = params.get('edit');
  const open = params.get('new') === '1' || !!editId;
  const editing = data.data?.find((r) => r.id === editId);
  const viewing = data.data?.find((r) => r.id === params.get('view'));
  const go = (s: string) => router.replace(`/rules${s}`, { scroll: false });
  const rows = (data.data ?? []).filter((r) => byFilter(r, filter) && (!q || `${r.name} ${r.destinationName}`.toLowerCase().includes(q.toLowerCase())));

  return (
    <>

      <div>
        <div className="flex flex-col gap-[16px] px-[12px] py-[20px] md:flex-row md:items-center md:justify-between md:px-[36px]">
          <div className="flex flex-col gap-[8px]">
            <h1 className="font-[Arimo,sans-serif] text-[24px] leading-[32px] text-black">Split Rules</h1>
            <p className="flex gap-[8px] text-[14px]">
              <Link href="/dashboard" className="font-medium text-[#33a7f5]">
                Dashboard
              </Link>
              <span className="text-[#bec2cc]">/</span>
              <span className="text-[#727a90]">Split Rules</span>
            </p>
          </div>
          <button onClick={() => go('?new=1')} className="flex h-[60px] items-center gap-[8px] rounded-[12px] bg-[#33a7f5] px-[16px] text-[14px] text-white">
            <Image src="/figma/plus-16.svg" alt="" width={16} height={16} /> Add New Rule
          </button>
        </div>
        <div className="mx-[12px] mb-[20px] flex flex-col gap-[16px] rounded-[24px] border border-[#e4e4e4] bg-white px-[8px] pb-[20px] pt-[8px] md:mx-[20px] md:rounded-[32px] md:px-[16px] md:pt-[16px]">
          {!verified && (
            <p role="status" className="rounded-[12px] border border-[#fedf89] bg-[#fffaeb] px-[16px] py-[12px] text-[14px] text-[#93370d]">
              You can set up rules now. They start moving money once your identity is verified.{' '}
              <Link href="/onboarding" className="font-semibold underline">
                Complete onboarding
              </Link>
            </p>
          )}
          <Allocation data={data} />
          <section className="flex flex-col gap-[10px] rounded-[24px] border border-[#e4e4e4] bg-[#f9f9f9] p-[8px]">
            <div className="flex flex-wrap items-center gap-[12px] px-[8px] md:h-[41px] md:flex-nowrap md:px-[16px]">
              <h2 className="w-full md:w-auto md:flex-1 text-[18px] text-[#171918]">All Salary Rules</h2>
              <label className="flex h-[44px] min-w-0 flex-1 items-center gap-[12px] rounded-[12px] border md:h-[40px] md:w-[146px] md:flex-none border-[#e4e4e4] px-[14px]">
                <Image src="/figma/search-20.svg" alt="" width={20} height={20} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search rules" className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-[#60635f]" />
              </label>
              <Segment value={filter} onChange={setFilter} />
            </div>
            <div className="overflow-x-auto rounded-[20px] border border-[#e4e4e4] bg-white">
              <div className="min-w-[1000px]">
                <div className="grid h-[46px] grid-cols-[14px_1.6fr_1.9fr_88px_164px_137px_96px] items-center gap-[28px] border-b border-[#e4e4e4] px-[14px] text-[12px] text-[#555653]">
                  <span className="size-[14px] rounded-[3px] border border-[#e4e4e4]" aria-hidden />
                  <span className="text-[13px]">Rule Name</span>
                  <span className="text-[13px]">Destination</span>
                  <span>Method</span>
                  <span>Date Created</span>
                  <span>Allocated This Month</span>
                  <span>Action</span>
                </div>
                {data.error ? (
                  <Retry msg={errorMessage(data.error)} retry={() => data.mutate()} />
                ) : !data.data ? (
                  <div className="space-y-[8px] p-[14px]">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[34px] rounded-[6px]" />)}</div>
                ) : !rows.length ? (
                  <p className="px-[14px] py-[40px] text-center text-[14px] text-[#555653]">{data.data.length ? 'No rules match.' : 'No rules yet. Add a rule to say how much of each salary goes where.'}</p>
                ) : (
                  rows.map((r) => (
                    <div key={r.id} className="grid h-[50px] grid-cols-[14px_1.6fr_1.9fr_88px_164px_137px_96px] items-center gap-[28px] border-b border-[#e4e4e4] px-[14px] text-[14px] text-[#171918] last:border-b-0">
                      <span className="size-[14px] rounded-[3px] border border-[#e4e4e4]" aria-hidden />
                      <span className="flex min-w-0 items-center gap-[8px]">
                        <button type="button" onClick={() => go(`?view=${r.id}`)} aria-label={`View ${r.name}`} className="truncate text-left hover:underline">{r.name}</button>
                        {r.status !== 'ACTIVE' && <span className="shrink-0 rounded-[20px] bg-[#f1f2f4] px-[6px] py-[2px] text-[12px] text-[#555653]">{r.status === 'DRAFT' ? 'Draft' : 'Paused'}</span>}
                      </span>
                      <span className="truncate">{r.destinationName}</span>
                      <span>{method(r)}</span>
                      <span>{created(r.createdAt)}</span>
                      <span className="font-medium text-black">{naira(r.allocatedThisMonthKobo)}</span>
                      <span className="flex items-center justify-end gap-[4px]">
                        {r.status === 'ACTIVE' ? (
                          <IconBtn label={`Pause ${r.name}`} onClick={() => act(r, 'pause')}>
                            <Image src="/figma/r-pause.svg" alt="" width={18} height={18} />
                          </IconBtn>
                        ) : (
                          <IconBtn label={`Resume ${r.name}`} onClick={() => act(r, 'activate')}>
                            <Play className="size-[18px]" strokeWidth={1.5} />
                          </IconBtn>
                        )}
                        <IconBtn label={`Edit ${r.name}`} onClick={() => go(`?edit=${r.id}`)}>
                          <Image src="/figma/r-edit.svg" alt="" width={18} height={18} />
                        </IconBtn>
                        <IconBtn label={`Delete ${r.name}`} onClick={() => act(r, 'delete')}>
                          <Image src="/figma/r-trash.svg" alt="" width={18} height={18} />
                        </IconBtn>
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
            {data.data && <p className="px-[10px] py-[6px] text-[14px] text-[#7c7c7c]">Showing {rows.length} of {data.data.length} rules</p>}
          </section>
        </div>
      </div>
      {viewing && <RuleDetail rule={viewing} onClose={() => go('')} />}
      {open && (editId ? editing ? <RuleModal initial={editing} onClose={() => go('')} onSaved={() => data.mutate()} /> : null : <RuleModal onClose={() => go('')} onSaved={() => data.mutate()} preset={params.get('wallet') ? { type: 'WALLET', id: params.get('wallet')! } : params.get('beneficiary') ? { type: 'BENEFICIARY', id: params.get('beneficiary')! } : undefined} />)}
    </>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button aria-label={label} title={label} onClick={onClick} className="flex size-[30px] items-center justify-center rounded-[8px] hover:bg-[#f5f5f5]">
      {children}
    </button>
  );
}

function Segment({ value, onChange, big }: { value: Filter; onChange: (f: Filter) => void; big?: boolean }) {
  return (
    <div role="tablist" className={clsx('flex rounded-[12px] border border-[#e4e4e4] bg-[#e4e4e4]/[.27] p-[2px]', big ? 'h-[40px]' : 'h-[40px]')}>
      {(
        [
          ['ALL', 'All'],
          ['ACTIVE', 'Active'],
          ['PAUSED', 'Paused'],
          ['DRAFT', 'Draft'],
        ] as const
      ).map(([v, l]) => (
        <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)} className={clsx('rounded-[10px] px-[8px] text-[14px] text-black', value === v && 'bg-white')}>
          {l}
        </button>
      ))}
    </div>
  );
}

function Bar({ segs, base }: { segs: { r: Rule; amount: number; color: string }[]; base: number }) {
  return (
    <div className="flex h-[26px] overflow-hidden rounded-[8px] bg-[rgba(236,236,236,0.67)]" role="img" aria-label="How each salary is split">
      {base > 0 &&
        segs.map((s) => (
          <div key={s.r.id} title={`${s.r.destinationName}: ${naira(s.amount)}`} className="h-full min-w-0 shrink" style={{ width: `${Math.min(100, (s.amount / base) * 100)}%`, backgroundColor: s.color, backgroundImage: 'url(/figma/r-stripe.svg)', backgroundSize: '228px 181px' }} />
        ))}
    </div>
  );
}

function Legend({ segs }: { segs: { r: Rule; color: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-[18px] gap-y-[6px] text-[14px] text-[#171918]">
      {segs.map((s) => (
        <li key={s.r.id} className="flex items-center gap-[8px]">
          <span className="size-[10px] rounded-full" style={{ background: s.color }} /> {s.r.destinationName.replace(/ \((wallet|[^)]*)\)$/, '')}
        </li>
      ))}
      <li className="flex items-center gap-[8px]">
        <span className="size-[10px] rounded-full bg-[#d7d7d7]" /> Spend Balance
      </li>
    </ul>
  );
}

function Allocation({ data }: { data: ReturnType<typeof useRules> }) {
  return (
    <div className="flex flex-col gap-[24px] rounded-[20px] p-[16px] md:gap-[34px] md:p-[30px]" style={{ background: 'linear-gradient(180deg,#eaf6ff,rgba(234,246,255,0))' }}>
      <div className="flex flex-wrap items-center justify-between gap-[16px]">
        <div className="flex flex-col gap-[6px]">
          <span className="text-[12px] text-[#555653]">Monthly Salary Baseline</span>
          <span className="text-[28px] font-medium text-[#171918] tabular-nums">{data.base ? naira(data.base) : 'No salary yet'}</span>
        </div>
        <div className="flex flex-wrap gap-x-[28px] gap-y-[12px]">
          {data.cycle && data.cycle.status !== 'NOT_SET' && (
            <div className="flex flex-col gap-[4px]">
              <span className="text-[12px] text-[#555653]">Next expected split</span>
              <span className="text-[18px] font-medium text-[#171918]">
                {new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(data.cycle.status === 'RECEIVED' ? data.cycle.nextExpectedDate : data.cycle.expectedDate))}
              </span>
              <span className="text-[12px] text-[#555653]">{data.cycle.status === 'AWAITED' ? 'Salary still awaited. No split runs until it arrives.' : 'Estimate. A split only runs after salary is confirmed.'}</span>
            </div>
          )}
          <div className="flex flex-col gap-[4px]">
            <span className="text-[12px] text-[#555653]">Total Allocated</span>
            <span className="text-[18px] font-medium text-[#171918] tabular-nums">{naira(data.total)}</span>
          </div>
          <div className="flex flex-col gap-[4px]">
            <span className="text-[12px] text-[#555653]">Spend Account Remainder</span>
            <span className="text-[18px] font-medium text-[#0f9523] tabular-nums">{naira(data.left)}</span>
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-[8px]">
        <p className="flex flex-wrap justify-between gap-x-[12px] text-[14px] text-[#696969]">
          <span>
            Allocation Progress:<span className="font-medium text-[#121212]">{data.pct}% of Salary</span>
          </span>
          <span>{naira(data.left)} unallocated</span>
        </p>
        <Bar segs={data.segs} base={data.base} />
        <Legend segs={data.segs} />
        <PlanPreview data={data} />
      </div>
    </div>
  );
}



/** Whole-plan preview: priority order, what each rule would move, what would be skipped, and why. */
function PlanPreview({ data }: { data: ReturnType<typeof useRules> }) {
  const { plan, active, base, available } = data;
  if (!active.length) return null;
  const names = new Map(active.map((r) => [r.id, r]));
  const skipped = plan.lines.filter((l) => l.status === 'SKIPPED_INSUFFICIENT_FUNDS');
  return (
    <div className="mt-[8px] rounded-[16px] border border-[#e4e4e4] bg-white/70 p-[12px] md:p-[16px]">
      <h3 className="text-[14px] font-medium text-[#171918]">Plan preview</h3>
      <p className="mt-[4px] text-[12px] text-[#555653]">
        Rules run in priority order: 1 first. Percentages are taken from the full salary. A rule that does not fit in what is left is skipped whole.
        {base > 0 ? ` Based on your last salary of ${naira(base)}.` : ' Based on a salary that has not arrived yet.'}
      </p>
      {base > 0 && (
        <ol className="mt-[8px] divide-y divide-[#eee] text-[14px]">
          {plan.lines.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-x-[12px] gap-y-[2px] py-[8px]">
              <span className="w-[22px] text-[12px] text-[#7c7c7c]" aria-label={`Priority ${l.priority}`}>{l.priority}</span>
              <span className="min-w-0 flex-1 truncate">{names.get(l.id)?.name} <span className="text-[#7c7c7c]">to {names.get(l.id)?.destinationName}</span></span>
              <span className="tabular-nums">{naira(l.requestedKobo)}</span>
              <span className={l.status === 'ALLOCATE' ? 'text-[#589e67]' : 'text-[#af4b4b]'}>{l.status === 'ALLOCATE' ? 'Will run' : 'Skipped: not enough left'}</span>
            </li>
          ))}
        </ol>
      )}
      <div role="status" aria-live="polite" className="mt-[8px] space-y-[4px] text-[13px]">
        {plan.overAllocatedPercent && <p className="text-[#b54708]">Your percentage rules add up to {(plan.totalPercentBps / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}%, which is more than 100% of your salary. Lower-priority rules will be skipped.</p>}
        {!plan.overAllocatedPercent && skipped.length > 0 && <p className="text-[#b54708]">{skipped.length} rule{skipped.length === 1 ? '' : 's'} would be skipped because the earlier ones use the money first. Raise the salary baseline, lower an amount, or change the priority.</p>}
        {base > 0 && available < plan.totalAllocatedKobo && <p className="text-[#b54708]">Your salary account currently holds {naira(available)}. Rules only run on confirmed salary that is available, so some may be skipped until more arrives.</p>}
        {base > 0 && plan.remainingKobo > 0 && <p className="text-[#555653]">{naira(plan.remainingKobo)} would stay in your salary account.</p>}
      </div>
    </div>
  );
}

// ---------------- create / edit ----------------

const field = 'h-[60px] w-full rounded-[12px] border border-[#d0d5dd] bg-white px-[14px] text-[16px] text-[#101828] outline-none placeholder:text-[#667085] focus:border-[#33a7f5] disabled:bg-[#f9fafb]';
const lbl = 'mb-[8px] block text-[14px] font-medium text-[#344054]';

interface RuleExecution {
  id: string;
  runId: string;
  status: string;
  reason: string | null;
  destinationName: string;
  amountKobo: number;
  requestedKobo: number;
  salaryKobo: number;
  receivedAt: string;
}

/** Full configuration of one rule plus every time a split run considered it (FR-17). */
function RuleDetail({ rule, onClose }: { rule: Rule; onClose: () => void }) {
  const [pageNo, setPageNo] = useState(1);
  const { data, error, mutate } = useSWR<Page<RuleExecution>>(`/rules/${rule.id}/executions?page=${pageNo}&pageSize=10`, fetcher);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  const config: [string, string][] = [
    ['Destination', `${rule.destinationName} (${rule.destinationType === 'WALLET' ? 'wallet' : 'beneficiary'})`],
    ['Method', method(rule)],
    ['Priority', String(rule.priority)],
    ['Status', rule.status === 'ACTIVE' ? 'Active' : rule.status === 'PAUSED' ? 'Paused' : 'Draft (not running)'],
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 md:items-center" role="dialog" aria-modal aria-labelledby="rule-detail-title" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[20px] bg-white md:w-[620px] md:rounded-[20px]">
        <div className="flex items-center justify-between px-[24px] py-[16px]">
          <h2 id="rule-detail-title" className="text-[20px] font-medium text-[#171918]">{rule.name}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="flex size-[44px] items-center justify-center">
            <Image src="/figma/x-close.svg" alt="" width={24} height={24} />
          </button>
        </div>
        <div className="overflow-y-auto px-[24px] pb-[24px]">
          <dl className="divide-y divide-[#e4e4e4] rounded-[12px] border border-[#e4e4e4] text-[14px]">
            {config.map(([k, val]) => (
              <div key={k} className="flex justify-between gap-[12px] px-[14px] py-[10px]">
                <dt className="text-[#555653]">{k}</dt>
                <dd className="text-right font-medium text-[#171918]">{val}</dd>
              </div>
            ))}
          </dl>
          <h3 className="mb-[8px] mt-[20px] text-[16px] text-[#171918]">Execution history</h3>
          {error ? (
            <Retry msg={errorMessage(error)} retry={() => mutate()} />
          ) : !data ? (
            <div className="skeleton h-[60px] rounded-[8px]" />
          ) : !data.items.length ? (
            <p className="rounded-[12px] bg-[#f5f5f5] px-[14px] py-[16px] text-[14px] text-[#555653]">This rule has not run yet. It runs when a salary is confirmed.</p>
          ) : (
            <>
              <ul className="divide-y divide-[#e4e4e4] rounded-[12px] border border-[#e4e4e4] text-[14px]">
                {data.items.map((x) => (
                  <li key={x.id} className="px-[14px] py-[10px]">
                    <div className="flex items-center justify-between gap-[12px]">
                      <Link href={`/splits/${x.runId}`} className="text-[#175cd3] hover:underline">{new Date(x.receivedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })} salary of {naira(x.salaryKobo)}</Link>
                      <span className="font-medium tabular-nums">{naira(x.amountKobo)}</span>
                    </div>
                    <p className="mt-[2px] text-[13px] text-[#555653]">
                      {x.status === 'SUCCESS' ? 'Paid' : x.status === 'PENDING' ? 'Pending' : x.status === 'FAILED' ? 'Failed' : 'Skipped'}
                      {x.requestedKobo !== x.amountKobo ? ` · requested ${naira(x.requestedKobo)}` : ''}
                      {x.reason ? ` · ${x.reason}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
              {data.totalPages > 1 && (
                <div className="mt-[8px] flex items-center justify-between text-[13px]">
                  <button type="button" disabled={pageNo <= 1} onClick={() => setPageNo(pageNo - 1)} className="rounded-[8px] border border-[#e4e4e4] px-[10px] py-[6px] disabled:opacity-40">Previous</button>
                  <span>Page {data.page} of {data.totalPages}</span>
                  <button type="button" disabled={pageNo >= data.totalPages} onClick={() => setPageNo(pageNo + 1)} className="rounded-[8px] border border-[#e4e4e4] px-[10px] py-[6px] disabled:opacity-40">Next</button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function RuleModal({ initial, preset, onClose, onSaved }: { initial?: Rule; preset?: { type: 'WALLET' | 'BENEFICIARY'; id: string }; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const { me } = useMe();
  const f = useForm(ruleSchema);
  const { data: wallets } = useSWR<Wallet[]>('/wallets', fetcher);
  const { data: bens } = useSWR<Beneficiary[]>('/beneficiaries', fetcher);
  const [v, setV] = useState({
    name: initial?.name ?? '',
    priority: String(initial?.priority ?? 1),
    type: (initial?.destinationType ?? preset?.type ?? 'WALLET') as 'WALLET' | 'BENEFICIARY',
    dest: initial?.destinationId ?? preset?.id ?? '',
    method: (initial?.method ?? 'FIXED') as 'FIXED' | 'PERCENT',
    amount: initial ? (initial.method === 'FIXED' ? String(initial.value / 100) : String(initial.value / 100)) : '',
  });
  const locked = initial?.status === 'ACTIVE';
  const { data: allRules } = useSWR<R[]>('/rules', fetcher);
  const { data: dash } = useSWR<{ lastSalaryKobo: number }>('/dashboard', fetcher);
  const draftValue = Math.round(Number(v.amount.replace(/,/g, '')) * 100);
  const preview = previewRule(
    dash?.lastSalaryKobo ?? 0,
    (allRules ?? []).filter((r) => r.status === 'ACTIVE'),
    { id: initial?.id, method: v.method, value: draftValue, priority: Number(v.priority), createdAt: initial?.createdAt },
  );
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [onClose]);
  const options = v.type === 'WALLET' ? (wallets ?? []).map((w) => ({ id: w.id, label: `${w.name} (current bal: ${formatNaira(w.balanceKobo)})` })) : (bens ?? []).map((b) => ({ id: b.id, label: `${b.name} (${b.bankName} •••• ${b.accountLast4})` }));
  const verified = me.kycStatus === 'APPROVED';
  const [review, setReview] = useState(false);

  function values() {
    const n = Number(v.amount.replace(/,/g, ''));
    const value = Number.isFinite(n) ? Math.round(n * 100) : NaN;
    return { name: v.name.trim(), destinationType: v.type, destinationId: v.dest, method: v.method, value, priority: Number(v.priority) };
  }

  /** New rules are reviewed first: nothing is saved until the user chooses to keep a draft or to activate. */
  async function toReview(e: React.FormEvent) {
    e.preventDefault();
    if (initial) return save(e, false);
    const ok = await f.submit(values(), async () => true);
    if (ok) setReview(true);
  }

  async function save(e: React.FormEvent | null, activate: boolean) {
    e?.preventDefault();
    const n = Number(v.amount.replace(/,/g, ''));
    const value = Number.isFinite(n) ? Math.round(n * 100) : NaN;
    const saved = await f.submit({ name: v.name.trim(), destinationType: v.type, destinationId: v.dest, method: v.method, value, priority: Number(v.priority) }, (d) =>
      api<Rule>(initial ? `/rules/${initial.id}` : '/rules', { method: initial ? 'PATCH' : 'POST', body: d }),
    );
    if (!saved) return;
    if (!initial && activate && verified) {
      try {
        await api(`/rules/${saved.id}/activate`, { method: 'POST' });
        toast('ok', 'Rule is active. It runs on your next salary.');
      } catch (err) {
        toast('bad', `Rule saved as a draft: ${errorMessage(err)}`);
      }
    } else toast('ok', initial ? 'Rule saved' : 'Rule saved as a draft. It will not run until you activate it.');
    onSaved();
    onClose();
  }

  if (review) {
    const dest = v.type === 'WALLET' ? (wallets ?? []).find((w) => w.id === v.dest) : (bens ?? []).find((b) => b.id === v.dest);
    const rows: [string, string][] = [
      ['Rule name', v.name.trim()],
      ['Destination', dest ? dest.name : '—'],
      ['Category', dest ? catLabel(dest.category) : '—'],
      ['Allocation method', v.method === 'FIXED' ? 'Fixed amount' : 'Percentage of salary'],
      ['Allocation value', v.method === 'FIXED' ? formatNaira(draftValue) : `${v.amount}%`],
      ['Priority', `${v.priority} (1 runs first)`],
    ];
    return (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 md:items-center" role="dialog" aria-modal aria-labelledby="rule-title">
        <div className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[20px] bg-white md:w-[520px] md:rounded-[20px]">
          <div className="px-[24px] pb-[12px] pt-[32px] text-center">
            <h2 id="rule-title" className="text-[22px] font-medium text-[#171918]">Review your rule</h2>
            <p className="mt-[6px] text-[14px] text-[#555653]">Nothing moves until you confirm. You can keep it as a draft instead.</p>
          </div>
          <dl className="mx-[24px] divide-y divide-[#e4e4e4] overflow-y-auto rounded-[12px] border border-[#e4e4e4] text-[14px]">
            {rows.map(([k, val]) => (
              <div key={k} className="flex justify-between gap-[12px] px-[14px] py-[10px]">
                <dt className="text-[#555653]">{k}</dt>
                <dd className="text-right font-medium text-[#171918]">{val}</dd>
              </div>
            ))}
          </dl>
          {!verified && <p role="note" className="mx-[24px] mt-[12px] rounded-[12px] bg-[#fffaeb] px-[14px] py-[10px] text-[14px] text-[#93370d]">Your identity is not verified yet, so this rule cannot be activated. Save it as a draft and activate it once verification is complete.</p>}
          {f.error && <p role="alert" className="mx-[24px] mt-[12px] rounded-[12px] bg-[#fef3f2] px-[14px] py-[10px] text-[14px] text-[#b42318]">{f.error}</p>}
          <div className="grid grid-cols-3 gap-[8px] px-[24px] py-[24px]">
            <button type="button" onClick={() => setReview(false)} disabled={f.busy} className="h-[52px] rounded-[12px] border border-[#d0d5dd] text-[15px] text-[#344054]">Edit</button>
            <button type="button" onClick={() => save(null, false)} disabled={f.busy} className="h-[52px] rounded-[12px] border border-[#d0d5dd] text-[15px] text-[#344054]">Save as draft</button>
            <button type="button" onClick={() => save(null, true)} disabled={f.busy || !verified} className="h-[52px] rounded-[12px] bg-[#33a7f5] text-[15px] text-white disabled:opacity-50">{f.busy ? 'Saving…' : 'Confirm and activate'}</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 md:items-center" role="dialog" aria-modal aria-labelledby="rule-title" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form noValidate onSubmit={toReview} className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[20px] bg-white md:w-[678px] md:rounded-[20px]">
        <div className="relative px-[24px] pb-[20px] pt-[40px] text-center" style={{ background: 'linear-gradient(180deg,#f1f1f1,#fff)' }}>
          <h2 id="rule-title" className="text-[24px] font-medium text-[#171918]">{initial ? 'Edit Split Rule' : 'Create Split Rule'}</h2>
          <p className="mt-[6px] text-[14px] text-[#171918]">Configure automatic distribution of incoming funds according</p>
          <button type="button" aria-label="Close" onClick={onClose} className="absolute right-[12px] top-[12px] flex size-[44px] items-center justify-center">
            <Image src="/figma/x-close.svg" alt="" width={24} height={24} />
          </button>
        </div>
        <div className="flex flex-col gap-[22px] overflow-y-auto px-[24px] pb-[24px]">
          {f.error && <p role="alert" className="rounded-[12px] border border-[#fda29b] bg-[#fef3f2] px-[14px] py-[10px] text-[14px] text-[#b42318]">{f.error}</p>}
          {locked && <p className="rounded-[12px] bg-[#eaf6ff] px-[14px] py-[10px] text-[14px] text-[#175cd3]">Pause this rule to change it.</p>}
          <div className="grid gap-[20px] md:grid-cols-2">
            <div>
              <label className={lbl} htmlFor="r-name">Rule Name *</label>
              <input id="r-name" className={field} placeholder="e.g Payment for gbese" maxLength={60} disabled={locked} value={v.name} onChange={(e) => (setV({ ...v, name: e.target.value }), f.clearField('name'))} aria-invalid={!!f.fieldErrors.name} />
              {f.fieldErrors.name && <p className="mt-[6px] text-[14px] text-[#d92d20]">{f.fieldErrors.name}</p>}
            </div>
            <div>
              <label className={lbl} htmlFor="r-pri">Priority</label>
              <select id="r-pri" className={field} disabled={locked} value={v.priority} onChange={(e) => setV({ ...v, priority: e.target.value })}>
                {Array.from({ length: 10 }, (_, i) => i + 1).map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <p className="mt-[6px] text-[12px] text-[#667085]">1 runs first.</p>
            </div>
          </div>
          <fieldset disabled={locked}>
            <legend className={lbl}>Destination Type *</legend>
            <div className="grid gap-[12px] md:grid-cols-2">
              {(
                [
                  ['WALLET', 'Move to Wallet', 'Internal budget, savings account', '/figma/dest-wallet.svg'],
                  ['BENEFICIARY', 'Send to Beneficiary', 'External bank payout', '/figma/dest-people.svg'],
                ] as const
              ).map(([t, title, sub, icon]) => (
                <label key={t} className={clsx('flex min-h-[66px] cursor-pointer items-center gap-[12px] rounded-[12px] border px-[12px]', v.type === t ? 'border-black' : 'border-[#e4e4e4]')}>
                  <input type="radio" name="type" className="sr-only" checked={v.type === t} onChange={() => setV({ ...v, type: t, dest: '' })} />
                  <span className="flex size-[42px] shrink-0 items-center justify-center rounded-[8px] bg-[#f5f5f5]">
                    <Image src={icon} alt="" width={24} height={24} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14px] font-medium text-[#171918]">{title}</span>
                    <span className="block truncate text-[13px] text-[#7c7c7c]">{sub}</span>
                  </span>
                  <Image src={v.type === t ? '/figma/radio-selected.svg' : '/figma/radio-on.svg'} alt="" width={24} height={24} className={clsx(v.type !== t && 'opacity-30')} />
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label className={lbl} htmlFor="r-dest">{v.type === 'WALLET' ? 'Select Wallet *' : 'Select Beneficiary *'}</label>
            {options.length || !(v.type === 'WALLET' ? wallets : bens) ? (
              <select id="r-dest" className={field} disabled={locked} value={v.dest} onChange={(e) => (setV({ ...v, dest: e.target.value }), f.clearField('destinationId'))} aria-invalid={!!f.fieldErrors.destinationId}>
                <option value="">{v.type === 'WALLET' ? 'Choose a wallet' : 'Choose a beneficiary'}</option>
                {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            ) : (
              <p className="rounded-[12px] border border-dashed border-[#d0d5dd] p-[14px] text-[14px] text-[#555653]">
                No {v.type === 'WALLET' ? 'wallets' : 'beneficiaries'} yet.{' '}
                <Link className="text-[#33a7f5] underline" href={v.type === 'WALLET' ? '/destinations?new=wallet' : '/destinations?tab=beneficiary&new=beneficiary'}>
                  {v.type === 'WALLET' ? 'Create a wallet' : 'Add a beneficiary'}
                </Link>{' '}
                first.
              </p>
            )}
            {f.fieldErrors.destinationId && <p className="mt-[6px] text-[14px] text-[#d92d20]">{f.fieldErrors.destinationId}</p>}
          </div>
          <div>
            <span className={lbl}>Allocation Method &amp; Value *</span>
            <div role="tablist" className="mb-[8px] inline-flex rounded-[10px] bg-[#f9f9f9] p-[4px]">
              {(
                [
                  ['FIXED', 'Fix Amount (₦)'],
                  ['PERCENT', 'Percentage (%)'],
                ] as const
              ).map(([m, l]) => (
                <button key={m} type="button" role="tab" aria-selected={v.method === m} disabled={locked} onClick={() => setV({ ...v, method: m, amount: '' })} className={clsx('h-[36px] rounded-[8px] px-[10px] text-[14px]', v.method === m ? 'bg-[#ededed] font-medium text-[#171918]' : 'text-[#7c7c7c]')}>
                  {l}
                </button>
              ))}
            </div>
            <input className={field} disabled={locked} inputMode="decimal" maxLength={v.method === 'FIXED' ? 14 : 6} placeholder={v.method === 'FIXED' ? 'e.g ₦30,000' : 'e.g 10'} aria-label={v.method === 'FIXED' ? 'Amount in naira' : 'Percentage of salary'} value={v.amount} onChange={(e) => (setV({ ...v, amount: e.target.value.replace(/[^\d.,]/g, '') }), f.clearField('value'))} aria-invalid={!!f.fieldErrors.value} />
            {f.fieldErrors.value && <p className="mt-[6px] text-[14px] text-[#d92d20]">{f.fieldErrors.value === 'Required' || f.fieldErrors.value.startsWith('Expected') ? 'Enter an amount' : f.fieldErrors.value}</p>}
          </div>
          <PreviewNote preview={preview} salary={dash?.lastSalaryKobo ?? 0} />
        </div>
        <div className="border-t border-[#e4e4e4] px-[24px] py-[24px]">
          <button type="submit" disabled={f.busy || locked} className="flex h-[60px] w-full items-center justify-center rounded-[12px] bg-[#33a7f5] text-[16px] font-medium text-white disabled:opacity-60">
            {f.busy ? 'Saving…' : initial ? 'Save Changes' : 'Review Split Rule'}
          </button>
        </div>
      </form>
    </div>
  );
}

function PreviewNote({ preview, salary }: { preview: ReturnType<typeof previewRule>; salary: number }) {
  if (preview.status === 'INCOMPLETE') return <p className="sr-only" aria-live="polite" />;
  const warn = preview.status === 'EXCEEDS_REMAINING' || preview.status === 'OVER_100_PERCENT';
  let text: string;
  if (preview.status === 'NO_BASELINE') text = 'No salary has arrived yet, so there is nothing to preview. Percentages and amounts apply from your next salary.';
  else if (preview.status === 'OVER_100_PERCENT') text = `Your active percentage rules would add up to ${(preview.totalPercentBps / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}% of your salary. Keep the total at 100% or less.`;
  else if (preview.status === 'EXCEEDS_REMAINING') text = `On your last salary of ${naira(salary)}, only ${naira(preview.remainingBeforeKobo)} is left when this rule runs, so it would be skipped (short by ${naira(preview.shortfallKobo)}). Raise its priority or lower the amount.`;
  else text = `On your last salary of ${naira(salary)}, this rule moves ${naira(preview.amountKobo)} and leaves ${naira(preview.remainingAfterKobo)} for the rules after it and your salary account.`;
  return (
    <p aria-live="polite" role="status" className={clsx('rounded-[12px] px-[14px] py-[10px] text-[14px]', warn ? 'bg-[#fffaeb] text-[#b54708]' : 'bg-[#eaf6ff] text-[#175cd3]')}>
      {warn && <span className="font-medium">Heads up: </span>}
      {text}
    </p>
  );
}

function Retry({ msg, retry }: { msg: string; retry: () => void }) {
  return (
    <div className="flex flex-col items-center gap-[8px] px-[16px] py-[40px] text-center text-[14px]">
      <p>{msg}</p>
      <button onClick={retry} className="h-[44px] rounded-[12px] border border-[#e4e4e4] bg-white px-[16px]">
        Try again
      </button>
    </div>
  );
}


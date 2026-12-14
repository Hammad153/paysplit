'use client';
import { formatDate, type Metric, type MetricsReport, type MetricWindow } from '@paysplit/contracts';
import clsx from 'clsx';
import Link from 'next/link';
import { useState } from 'react';
import useSWR from 'swr';
import { Segment } from '@/components/admin-ui';
import { Badge, LoadError, PageHeader, Skeleton } from '@/components/ui';
import { errorMessage, fetcher } from '@/lib/api';

/** PRD 4.2 success metrics. Off the Figma board: built from the console's existing card and badge parts. */
const WINDOWS: [MetricWindow, string][] = [['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['all', 'All time']];
const TOPICS: Record<string, string> = { ONBOARDING: 'Onboarding', SALARY_PAYMENTS: 'Salary payments', RULES: 'Rules', TRANSFERS: 'Transfers', OTHER: 'Other' };

type Tone = 'ok' | 'warn' | 'bad' | 'muted' | 'info';
/** Launch targets are agreed after baseline (PRD 4.2), so only the zero-tolerance and reconciliation metrics carry a verdict. */
function verdict(m: Metric): { tone: Tone; word: string; href?: string } {
  if (m.value === null) return { tone: 'muted', word: 'No data yet' };
  if (m.key === 'duplicate_execution') return m.value === 0 ? { tone: 'ok', word: 'On target' } : { tone: 'bad', word: 'Needs you now', href: '/admin/runs' };
  if (m.key === 'reconciliation') return m.value === 100 ? { tone: 'ok', word: 'All reconciled' } : { tone: 'warn', word: 'Check transfers', href: '/admin/reconciliation' };
  return { tone: 'info', word: 'Baseline' };
}
const edge: Record<Tone, string> = { ok: 'border-l-ok', warn: 'border-l-warn', bad: 'border-l-bad', muted: 'border-l-line', info: 'border-l-accent' };

function MetricCard({ m }: { m: Metric }) {
  const v = verdict(m);
  return (
    <article className={clsx('flex h-full flex-col gap-[8px] rounded-[16px] border border-[#e4e4e4] border-l-[4px] bg-white p-[16px]', edge[v.tone])}>
      <div className="flex items-start justify-between gap-[8px]">
        <h2 className="text-[15px] font-medium text-[#171918]">{m.name}</h2>
        {v.href ? <Link href={v.href}><Badge tone={v.tone}>{v.word}</Badge></Link> : <Badge tone={v.tone}>{v.word}</Badge>}
      </div>
      <p className="text-[30px] font-medium tabular-nums text-[#171918]">
        {m.value === null ? '—' : m.kind === 'rate' ? `${m.value}%` : m.value}
      </p>
      <p className="text-[13px] text-[#555653] tabular-nums">
        {m.kind === 'rate' ? `${m.numerator} of ${m.denominator}` : m.breakdown ? Object.entries(m.breakdown).map(([k, n]) => `${n} ${k === 'splitRuns' ? 'split runs' : 'transfers'}`).join(' · ') : ''}
      </p>
      {m.key === 'support_contact' && m.breakdown && Object.keys(m.breakdown).length > 0 && (
        <p className="text-[13px] text-[#555653]">{Object.entries(m.breakdown).map(([k, n]) => `${TOPICS[k] ?? k}: ${n}`).join(' · ')}</p>
      )}
      <p className="text-[13px] text-[#7c7c7c]">{m.definition}</p>
      <p className="mt-auto pt-[4px] text-[12px] text-[#7c7c7c]">Owner: {m.owner} · {m.goodWhen === 'higher' ? 'Higher is better' : 'Lower is better'}</p>
    </article>
  );
}

export default function Metrics() {
  const [win, setWin] = useState<MetricWindow>('30');
  const { data, error, mutate, isValidating } = useSWR<MetricsReport>(`/admin/metrics?window=${win}`, fetcher, { keepPreviousData: true });
  return (
    <div>
      <PageHeader
        title="Success metrics"
        sub={data ? `${data.since ? `Since ${formatDate(data.since)}` : 'All time'} · worked out ${formatDate(data.generatedAt, true)}. Demo accounts are left out.` : 'Launch metrics from the product requirements, counted from the records.'}
        actions={<Segment value={win} options={WINDOWS} onChange={setWin} />}
      />
      {error ? (
        <LoadError message={errorMessage(error)} retry={() => mutate()} />
      ) : !data ? (
        <div className="grid gap-[12px] sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[200px]" />)}</div>
      ) : (
        <div aria-busy={isValidating} className="grid gap-[12px] sm:grid-cols-2 xl:grid-cols-3">
          {data.metrics.map((m) => <MetricCard key={m.key} m={m} />)}
        </div>
      )}
      <p className="mt-[16px] text-[13px] text-[#7c7c7c]">
        Support messages are listed under <Link href="/admin/support" className="text-[#33a7f5] underline">Support requests</Link>; held or failed transfers under{' '}
        <Link href="/admin/reconciliation" className="text-[#33a7f5] underline">Reconciliation</Link>.
      </p>
    </div>
  );
}

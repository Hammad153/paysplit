'use client';
import { formatDate, formatNaira } from '@paysplit/contracts';
import { ChevronRight, Zap } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import useSWR from 'swr';
import { useConfirm, useToast } from '@/components/feedback';
import { Badge, Banner, Button, Card, Empty, LoadError, Money, PageHeader, Pagination, Skeleton } from '@/components/ui';
import { api, errorMessage, fetcher, newIdempotencyKey } from '@/lib/api';
import type { Page, Run } from '@/lib/types';

interface Preview {
  eligible: boolean;
  reason: string | null;
  salaryKobo?: number;
  availableKobo: number;
  remainingKobo?: number;
  items: { ruleId: string; ruleName: string; destinationName: string; destinationType: string; amountKobo: number; status: string }[];
}

export default function Splits() {
  const toast = useToast();
  const confirm = useConfirm();
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const key = useRef<string | null>(null);
  const { data: runs, error, mutate } = useSWR<Page<Run>>(`/splits/runs?page=${page}&pageSize=10`, fetcher);
  const { data: preview, mutate: mutatePreview } = useSWR<Preview>('/splits/preview', fetcher);

  async function runNow() {
    if (!preview?.eligible) return;
    const ok = await confirm({
      title: 'Split this salary now?',
      body: 'Wallet moves happen at once. Bank transfers are sent and confirmed by the bank shortly after.',
      fields: [
        { label: 'Salary', value: formatNaira(preview.salaryKobo ?? 0) },
        ...preview.items.filter((i) => i.status === 'ALLOCATE').map((i) => ({ label: i.destinationName, value: formatNaira(i.amountKobo) })),
        { label: 'Stays in salary account', value: formatNaira(preview.remainingKobo ?? 0) },
      ],
      confirmLabel: 'Run split',
    });
    if (!ok) return;
    key.current ??= newIdempotencyKey(); // reused on retry so a double click or a retry cannot split twice
    setBusy(true);
    try {
      const run = await api<{ id: string; status: string }>('/splits/run-now', { method: 'POST', headers: { 'Idempotency-Key': key.current } });
      key.current = null;
      toast('ok', 'Split started');
      mutate();
      mutatePreview();
      window.location.href = `/splits/${run.id}`;
    } catch (e) {
      toast('bad', errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader title="Splits" sub="Each salary is split once, automatically. If it did not run, you can run it here." />
      <Card className="mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Run now</h2>
            <p className="text-sm text-muted">{preview ? (preview.eligible ? `A salary of ${formatNaira(preview.salaryKobo ?? 0)} has not been split yet.` : preview.reason) : 'Checking…'}</p>
          </div>
          <Button onClick={runNow} busy={busy} disabled={!preview?.eligible}>
            <Zap className="size-4" /> Run split now
          </Button>
        </div>
        {preview?.eligible && (
          <ul className="mt-4 divide-y divide-line rounded-xl border border-line text-sm">
            {preview.items.map((i) => (
              <li key={i.ruleId} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="min-w-0 truncate">
                  {i.ruleName} → {i.destinationName}
                </span>
                {i.status === 'ALLOCATE' ? <Money kobo={i.amountKobo} className="font-medium" /> : <Badge status="SKIPPED_INSUFFICIENT_FUNDS" />}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {error ? (
        <LoadError message={errorMessage(error)} retry={() => mutate()} />
      ) : !runs ? (
        <Skeleton className="h-56" />
      ) : runs.items.length ? (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {runs.items.map((r) => (
              <li key={r.id}>
                <Link href={`/splits/${r.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-surface-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      <Money kobo={r.allocatedKobo} /> split from <Money kobo={r.baseKobo} />
                    </p>
                    <p className="text-xs text-muted">
                      {formatDate(r.createdAt, true)} · {r.trigger === 'AUTO' ? 'Automatic' : 'Run manually'}
                    </p>
                    {r.toWalletsKobo !== undefined && (
                      <p className="mt-1 text-xs text-muted">
                        Wallets <Money kobo={r.toWalletsKobo} /> · Beneficiaries <Money kobo={r.toBeneficiariesKobo ?? 0} /> · Left in salary account <Money kobo={r.remainingKobo ?? 0} />
                      </p>
                    )}
                  </div>
                  <Badge status={r.status} />
                  <ChevronRight className="size-4 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
          <div className="px-4 pb-4">
            <Pagination page={runs.page} totalPages={runs.totalPages} total={runs.total} onPage={setPage} />
          </div>
        </Card>
      ) : (
        <Empty title="No splits yet" body="When your salary arrives and you have active rules, the split shows here." />
      )}
      {preview && !preview.eligible && preview.availableKobo > 0 && <div className="mt-4"><Banner tone="info">{formatNaira(preview.availableKobo)} is in your salary account and is yours to use.</Banner></div>}
    </div>
  );
}

'use client';
import { formatDate } from '@paysplit/contracts';
import Link from 'next/link';
import type { ReactNode } from 'react';
import useSWR from 'swr';
import { Panel, td, th } from '@/components/admin-ui';
import { Banner, Button, LoadError, Money, PageHeader, Skeleton } from '@/components/ui';
import { errorMessage, fetcher } from '@/lib/api';

/** Scope §5 reconciliation. Off the Figma board: built from the console's existing panel and table parts. Read-only. */
interface T { id: string; reference: string; status: string; amountKobo: number; attempts: number; failureReason: string | null; createdAt: string; updatedAt: string; userId: string; userEmail: string }
interface Report {
  checkedAt: string;
  clean: boolean;
  heldTransfers: T[];
  stuckTransfers: T[];
  failedTransfers: T[];
  eventErrors: { id: string; provider: string; type: string; eventKey: string; error: string; createdAt: string }[];
  unbalancedTransactions: { id: string; reference: string; kind: string; offByKobo: number; createdAt: string }[];
  balanceMismatches: { id: string; code: string; cachedKobo: number; entriesKobo: number }[];
}

function Section<R>({ title, why, rows, head, row, none }: { title: string; why: string; rows: R[]; head: string[]; row: (r: R) => ReactNode; none: string }) {
  return (
    <Panel title={`${title} (${rows.length})`}>
      <p className="border-b border-[#e4e4e4] px-[12px] py-[10px] text-[13px] text-[#555653]">{why}</p>
      {rows.length ? (
        <table className="w-full">
          <thead><tr>{head.map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
          <tbody>{rows.map(row)}</tbody>
        </table>
      ) : (
        <p className="px-[12px] py-[14px] text-[14px] text-[#0f9523]">{none}</p>
      )}
    </Panel>
  );
}

const transferRow = (t: T) => (
  <tr key={t.id}>
    <td className={td}><Link href={`/admin/users/${t.userId}`} className="text-[#33a7f5] underline">{t.userEmail}</Link></td>
    <td className={`${td} font-mono text-[12px]`}>{t.reference}</td>
    <td className={`${td} tabular-nums`}><Money kobo={t.amountKobo} /></td>
    <td className={td}>{t.attempts}</td>
    <td className={td}>{formatDate(t.createdAt, true)}</td>
    <td className={`${td} whitespace-normal`}>{t.failureReason ?? '—'}</td>
  </tr>
);
const transferHead = ['User', 'Reference', 'Amount', 'Tries', 'Started', 'Reason'];

export default function Reconciliation() {
  const { data: r, error, mutate, isValidating } = useSWR<Report>('/admin/reconciliation', fetcher, { refreshInterval: 60_000 });
  return (
    <div>
      <PageHeader title="Reconciliation" sub={r ? `Checked ${formatDate(r.checkedAt, true)}` : 'Transfers the bank has not confirmed and ledger checks.'} actions={<Button variant="secondary" busy={isValidating} onClick={() => mutate()}>Check again</Button>} />
      {error ? (
        <LoadError message={errorMessage(error)} retry={() => mutate()} />
      ) : !r ? (
        <Skeleton className="h-[320px]" />
      ) : (
        <div className="flex flex-col gap-[16px]">
          {r.clean ? (
            <Banner tone="ok">Everything reconciles: no held or stuck transfers, no provider errors, and every ledger balance matches its entries.</Banner>
          ) : (
            <Banner tone="bad">Some items need a person to look at them. Held transfers keep the money in clearing until the bank confirms; nothing is refunded twice.</Banner>
          )}
          <Section title="Held transfers" why="The bank could not confirm these. The money stays in clearing until the outcome is known; the hourly check keeps asking the provider." rows={r.heldTransfers} head={transferHead} row={transferRow} none="None held." />
          <Section title="Waiting over an hour" why="Sent, but no final answer from the bank after an hour." rows={r.stuckTransfers} head={transferHead} row={transferRow} none="Nothing waiting." />
          <Section title="Failed in the last 7 days" why="Already refunded to the user's salary account; listed so support can follow up." rows={r.failedTransfers} head={transferHead} row={transferRow} none="No failed transfers." />
          <Section
            title="Provider event errors"
            why="Webhooks we received but could not process."
            rows={r.eventErrors}
            head={['Provider', 'Event', 'Error', 'Received']}
            row={(e) => (
              <tr key={e.id}>
                <td className={td}>{e.provider}</td>
                <td className={td}>{e.type}</td>
                <td className={`${td} whitespace-normal`}>{e.error}</td>
                <td className={td}>{formatDate(e.createdAt, true)}</td>
              </tr>
            )}
            none="No processing errors."
          />
          <Section
            title="Unbalanced ledger transactions"
            why="Double entry: each transaction's entries must add up to zero."
            rows={r.unbalancedTransactions}
            head={['Reference', 'Kind', 'Off by', 'Posted']}
            row={(t) => (
              <tr key={t.id}>
                <td className={`${td} font-mono text-[12px]`}>{t.reference}</td>
                <td className={td}>{t.kind}</td>
                <td className={td}><Money kobo={t.offByKobo} /></td>
                <td className={td}>{formatDate(t.createdAt, true)}</td>
              </tr>
            )}
            none="Every transaction balances."
          />
          <Section
            title="Balance mismatches"
            why="The stored balance of an account must equal the sum of its entries."
            rows={r.balanceMismatches}
            head={['Account', 'Stored', 'From entries']}
            row={(a) => (
              <tr key={a.id}>
                <td className={`${td} font-mono text-[12px]`}>{a.code}</td>
                <td className={td}><Money kobo={a.cachedKobo} /></td>
                <td className={td}><Money kobo={a.entriesKobo} /></td>
              </tr>
            )}
            none="Every balance matches its entries."
          />
        </div>
      )}
    </div>
  );
}

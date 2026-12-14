'use client';
import { adminKycDecisionSchema, adminTestPayInSchema, formatDate, formatNaira, formatPercent, previewPlan } from '@paysplit/contracts';
import Link from 'next/link';
import { use, useState } from 'react';
import useSWR from 'swr';
import { useConfirm, useToast } from '@/components/feedback';
import { Badge, Banner, Button, Card, Empty, Input, LoadError, Money, MoneyInput, PageHeader, PageSkeleton, Select } from '@/components/ui';
import { api, ApiError, errorMessage, fetcher } from '@/lib/api';
import { useForm } from '@/lib/use-form';

interface Detail {
  user: { id: string; email: string; firstName: string; lastName: string; kycStatus: string; phoneNumber: string | null; disabled: boolean; createdAt: string };
  salaryBalanceKobo: number;
  collectionAccount: { status: string; accountNumber: string | null; bankName: string | null; accountName: string | null; failureReason: string | null } | null;
  kycChecks: { id: string; idType: string; idLast4: string; status: string; reason: string | null; provider: string; createdAt: string }[];
  wallets: { id: string; name: string; category: string; balanceKobo: number }[];
  beneficiaries: { id: string; name: string; bankName: string; accountLast4: string }[];
  rules: { id: string; name: string; method: string; value: number; priority: number; status: string }[];
  runs: { id: string; status: string; trigger: string; baseKobo: number; allocatedKobo: number; createdAt: string }[];
  salaryPayments: { id: string; amountKobo: number; source: string; senderName: string | null; receivedAt: string }[];
}

export default function AdminUser({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const toast = useToast();
  const confirm = useConfirm();
  const { data: d, error, mutate } = useSWR<Detail>(`/admin/users/${id}`, fetcher);
  const kf = useForm(adminKycDecisionSchema);
  const pf = useForm(adminTestPayInSchema);
  const [decision, setDecision] = useState({ decision: 'APPROVED', reason: '' });
  const [payIn, setPayIn] = useState<{ amountKobo: number | null; narration: string }>({ amountKobo: null, narration: '' });

  if (error instanceof ApiError && error.status === 404) return <Empty title="User not found" body="" action={<Link href="/admin/users">Back</Link>} />;
  if (error) return <LoadError message={errorMessage(error)} retry={() => mutate()} />;
  if (!d) return <PageSkeleton />;
  const u = d.user;

  return (
    <div className="space-y-4">
      <Link href="/admin/users" className="text-sm text-muted">
        ← Users
      </Link>
      <PageHeader
        title={`${u.firstName} ${u.lastName}`}
        sub={`${u.email} · ${u.phoneNumber ?? 'no phone'} · joined ${formatDate(u.createdAt)}`}
        actions={
          <Button
            variant={u.disabled ? 'secondary' : 'danger'}
            onClick={async () => {
              if (!(await confirm({ title: u.disabled ? 'Enable this user?' : 'Disable this user?', body: u.disabled ? 'They can sign in again.' : 'They are signed out everywhere and cannot sign in. Money already in transit continues.', fields: [{ label: 'User', value: u.email }], confirmLabel: u.disabled ? 'Enable' : 'Disable', danger: !u.disabled }))) return;
              try {
                await api(`/admin/users/${id}/${u.disabled ? 'enable' : 'disable'}`, { method: 'POST' });
                toast('ok', u.disabled ? 'User enabled' : 'User disabled');
                mutate();
              } catch (e) {
                toast('bad', errorMessage(e));
              }
            }}
          >
            {u.disabled ? 'Enable user' : 'Disable user'}
          </Button>
        }
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <p className="text-sm text-muted">Salary account balance</p>
          <Money kobo={d.salaryBalanceKobo} className="text-2xl font-semibold" />
          <p className="mt-3 text-sm text-muted">Collection account</p>
          {d.collectionAccount ? (
            <p className="text-sm">
              <Badge status={d.collectionAccount.status} /> {d.collectionAccount.accountNumber ?? ''} {d.collectionAccount.bankName ?? ''}
              {d.collectionAccount.failureReason && <span className="block text-bad">{d.collectionAccount.failureReason}</span>}
            </p>
          ) : (
            <p className="text-sm">None yet (opens after KYC approval)</p>
          )}
        </Card>
        <Card className="lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">KYC</h2>
            <Badge status={u.kycStatus} />
          </div>
          <ul className="mt-2 divide-y divide-line text-sm">
            {d.kycChecks.map((k) => (
              <li key={k.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  {k.idType} •••• {k.idLast4} · {k.provider} · {formatDate(k.createdAt, true)}
                </span>
                <span>
                  <Badge status={k.status} /> {k.reason}
                </span>
              </li>
            ))}
            {!d.kycChecks.length && <li className="py-2 text-muted">No checks submitted.</li>}
          </ul>
          <form
            noValidate
            className="mt-4 grid gap-3 sm:grid-cols-3"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!(await confirm({ title: 'Record this KYC decision?', body: 'The user is told by email and in the app. Approval opens their salary account.', fields: [{ label: 'User', value: u.email }, { label: 'Decision', value: decision.decision }], confirmLabel: 'Record decision', danger: decision.decision === 'REJECTED' }))) return;
              const ok = await kf.submit(decision, (b) => api(`/admin/users/${id}/kyc`, { method: 'POST', body: b }));
              if (ok !== undefined) {
                toast('ok', 'Decision recorded');
                setDecision({ ...decision, reason: '' });
                mutate();
              }
            }}
          >
            {kf.error && <div className="sm:col-span-3"><Banner>{kf.error}</Banner></div>}
            <Select label="Decision" value={decision.decision} onChange={(e) => setDecision({ ...decision, decision: e.target.value })}>
              <option value="APPROVED">Approve</option>
              <option value="ACTION_REQUIRED">Ask to retry</option>
              <option value="REJECTED">Reject</option>
            </Select>
            <Input label="Reason (shown to the user)" placeholder="e.g. Documents checked manually" maxLength={300} value={decision.reason} onChange={(e) => setDecision({ ...decision, reason: e.target.value })} error={kf.fieldErrors.reason} />
            <div className="flex items-end">
              <Button type="submit" block busy={kf.busy}>
                Save decision
              </Button>
            </div>
          </form>
        </Card>
      </div>
      <Card id="pay-in" className="scroll-mt-[80px]">
        <h2 className="font-semibold">Test salary pay-in</h2>
        <p className="text-sm text-muted">Records a simulated credit (labelled ADMIN_TEST). It runs the same event processing and split logic as a provider credit, but no money moves through the payment provider and it is not counted as confirmed provider salary. Disabled in production and with live keys.</p>
        <form
          noValidate
          className="mt-4 grid gap-3 sm:grid-cols-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const plan = payIn.amountKobo
              ? previewPlan(payIn.amountKobo, d.rules.filter((r) => r.status === 'ACTIVE').map((r) => ({ id: r.id, name: r.name, method: r.method as 'FIXED' | 'PERCENT', value: r.value, priority: r.priority, createdAt: '1970-01-01T00:00:00Z' })))
              : null;
            const planned = new Map(plan?.lines.map((l) => [l.id, l]) ?? []);
            if (payIn.amountKobo && !(await confirm({ title: 'Send a test pay-in?', body: 'Simulated credit: it does not move money through the payment provider.', fields: [{ label: 'User', value: u.email }, { label: 'Amount', value: formatNaira(payIn.amountKobo) }, ...d.rules.filter((r) => r.status === 'ACTIVE').map((r) => ({ label: `${r.priority}. ${r.name}`, value: planned.get(r.id) ? `${formatNaira(planned.get(r.id)!.requestedKobo)}: ${planned.get(r.id)!.status === 'ALLOCATE' ? 'will run' : 'will be skipped'}` : '-' })), { label: 'Stays in salary account', value: formatNaira(plan?.remainingKobo ?? payIn.amountKobo) }], confirmLabel: 'Send test pay-in' }))) return;
            const ok = await pf.submit({ userId: id, amountKobo: payIn.amountKobo, narration: payIn.narration || undefined }, (b) => api('/admin/test-pay-in', { method: 'POST', body: b }));
            if (ok !== undefined) {
              toast('ok', 'Simulated pay-in recorded. The split runs within a few seconds; see Split runs for the result.');
              setPayIn({ amountKobo: null, narration: '' });
              setTimeout(() => mutate(), 2500);
            }
          }}
        >
          {pf.error && <div className="sm:col-span-3"><Banner>{pf.error}</Banner></div>}
          <MoneyInput key={String(payIn.amountKobo === null)} label="Amount" placeholder="850000.00" valueKobo={payIn.amountKobo} onKobo={(k) => setPayIn({ ...payIn, amountKobo: k })} error={pf.fieldErrors.amountKobo} />
          <Input label="Sender name (optional)" placeholder="Test employer" maxLength={100} value={payIn.narration} onChange={(e) => setPayIn({ ...payIn, narration: e.target.value })} />
          <div className="flex items-end">
            <Button type="submit" block busy={pf.busy} disabled={d.collectionAccount?.status !== 'ACTIVE'}>
              Send test pay-in
            </Button>
          </div>
        </form>
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <h2 className="mb-2 font-semibold">Rules</h2>
          <ul className="divide-y divide-line text-sm">
            {d.rules.map((r) => (
              <li key={r.id} className="flex justify-between gap-2 py-2">
                <span>
                  {r.priority}. {r.name} · {r.method === 'FIXED' ? formatNaira(r.value) : formatPercent(r.value)}
                </span>
                <Badge status={r.status} />
              </li>
            ))}
            {!d.rules.length && <li className="py-2 text-muted">No rules.</li>}
          </ul>
        </Card>
        <Card>
          <h2 className="mb-2 font-semibold">Recent split runs</h2>
          <ul className="divide-y divide-line text-sm">
            {d.runs.map((r) => (
              <li key={r.id} className="flex justify-between gap-2 py-2">
                <span>
                  {formatDate(r.createdAt, true)} · {formatNaira(r.allocatedKobo)} of {formatNaira(r.baseKobo)} · {r.trigger.toLowerCase()}
                </span>
                <Badge status={r.status} />
              </li>
            ))}
            {!d.runs.length && <li className="py-2 text-muted">No runs.</li>}
          </ul>
        </Card>
        <Card>
          <h2 className="mb-2 font-semibold">Wallets</h2>
          <ul className="divide-y divide-line text-sm">
            {d.wallets.map((w) => (
              <li key={w.id} className="flex justify-between py-2">
                <span>{w.name}</span>
                <Money kobo={w.balanceKobo} />
              </li>
            ))}
            {!d.wallets.length && <li className="py-2 text-muted">No wallets.</li>}
          </ul>
        </Card>
        <Card>
          <h2 className="mb-2 font-semibold">Beneficiaries</h2>
          <ul className="divide-y divide-line text-sm">
            {d.beneficiaries.map((b) => (
              <li key={b.id} className="flex justify-between py-2">
                <span>{b.name}</span>
                <span className="text-muted">
                  {b.bankName} •••• {b.accountLast4}
                </span>
              </li>
            ))}
            {!d.beneficiaries.length && <li className="py-2 text-muted">No beneficiaries.</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}

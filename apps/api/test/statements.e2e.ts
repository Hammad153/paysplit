import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, bootApp, chargeSuccess, createUser, type Harness, postWebhook } from './helpers/app';

let h: Harness;
beforeAll(async () => {
  h = await bootApp();
});
afterAll(async () => {
  await h?.close();
});

describe('statements', () => {
  it('totals reconcile with the transaction rows, CSV and summary endpoint agree, and users only see their own', async () => {
    const u = await createUser(h);
    const other = await createUser(h);
    const w = await api(h, u).post('/wallets', { name: 'Pot', category: 'SAVINGS' });
    const rule = await api(h, u).post('/rules', { name: 'Pot', destinationType: 'WALLET', destinationId: w.body.id, method: 'FIXED', value: 12_345, priority: 1 });
    await api(h, u).post(`/rules/${rule.body.id}/activate`);
    expect((await postWebhook(h, chargeSuccess(u.customerCode, 80_000))).status).toBe(200);
    expect((await postWebhook(h, chargeSuccess(other.customerCode, 999_999))).status).toBe(200);

    const list = await api(h, u).get('/transactions?pageSize=100');
    const rows = list.body.items as { kind: string; status: string; amountKobo: number }[];
    const sum = (k: string) => rows.filter((r) => r.kind === k && r.status === 'SUCCESS').reduce((s, r) => s + r.amountKobo, 0);

    const summary = await api(h, u).get('/statements/summary');
    expect(summary.status).toBe(200);
    expect(summary.body.salaryReceivedKobo).toBe(sum('PAY_IN'));
    expect(summary.body.salaryReceivedKobo).toBe(80_000);
    expect(summary.body.allocatedToWalletsKobo).toBe(12_345);
    expect(summary.body.allocatedToWalletsKobo).toBe(sum('SPLIT_TO_WALLET'));

    const csv = await api(h, u).get('/statements?format=csv');
    expect(csv.status).toBe(200);
    const text: string = csv.text;
    expect(text).toContain('"Salary received","800.00"');
    expect(text).toContain('"Allocated to wallets","123.45"');
    expect(text).not.toContain('9999.99');

    const pdf = await api(h, u).get('/statements?format=pdf');
    expect(pdf.status).toBe(200);
    expect(String(pdf.headers['content-type'])).toContain('application/pdf');
  });

  it('a date range with no activity gives zero totals', async () => {
    const u = await createUser(h);
    const r = await api(h, u).get('/statements/summary?from=2001-01-01&to=2001-01-31');
    expect(r.body).toMatchObject({ salaryReceivedKobo: 0, allocatedToWalletsKobo: 0, count: 0 });
  });
});

describe('receipts', () => {
  it('are issued for successful transactions only', async () => {
    const u = await createUser(h);
    expect((await postWebhook(h, chargeSuccess(u.customerCode, 10_000))).status).toBe(200);
    const list = await api(h, u).get('/transactions');
    const ok = list.body.items.find((t: { status: string }) => t.status === 'SUCCESS');
    expect((await api(h, u).get(`/transactions/${ok.id}/receipt.pdf`)).status).toBe(200);
  });
});

describe('split history', () => {
  it('lists totals per run and says exactly why a rule was skipped', async () => {
    const u = await createUser(h);
    const w1 = await api(h, u).post('/wallets', { name: 'Wallet A', category: 'SAVINGS' });
    const w2 = await api(h, u).post('/wallets', { name: 'Wallet B', category: 'SAVINGS' });
    for (const [i, [w, v]] of [[w1, 60_000], [w2, 50_000]].entries()) {
      const r = await api(h, u).post('/rules', { name: `Rule ${i + 1}`, destinationType: 'WALLET', destinationId: (w as { body: { id: string } }).body.id, method: 'FIXED', value: v, priority: i + 1 });
      const act = await api(h, u).post(`/rules/${r.body.id}/activate`);
      expect([r.status, act.status], JSON.stringify(r.body)).toEqual([201, 200]);
    }
    expect((await postWebhook(h, chargeSuccess(u.customerCode, 100_000))).status).toBe(200);
    const runs = await api(h, u).get('/splits/runs');
    const run = runs.body.items[0];
    expect(run).toMatchObject({ baseKobo: 100_000, toWalletsKobo: 60_000, toBeneficiariesKobo: 0, remainingKobo: 40_000 });
    const detail = await api(h, u).get(`/splits/runs/${run.id}`);
    const skipped = detail.body.items.find((i: { status: string }) => i.status === 'SKIPPED_INSUFFICIENT_FUNDS');
    expect(skipped.reason).toMatch(/needs ₦500(\.00)? but only ₦400(\.00)? was left/);
    expect(skipped.ruleSnapshot.availableAtTurnKobo).toBe(40_000);
  });
});

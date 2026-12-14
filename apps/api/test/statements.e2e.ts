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

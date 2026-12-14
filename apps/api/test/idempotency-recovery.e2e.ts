import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SalaryPayment, SplitRun } from '../src/entities';
import { accountCode, LedgerService } from '../src/core/ledger.service';
import { api, bootApp, chargeSuccess, createUser, type Harness, postWebhook, type TestUser } from './helpers/app';

/**
 * A request key that was claimed but never completed (process died mid-request) must not block the user
 * forever, and recovering it must never move money twice: the real state is inspected first.
 */
let h: Harness;
beforeAll(async () => {
  h = await bootApp();
});
afterAll(async () => {
  await h?.close();
});

const balance = (code: string) => h.app.get(LedgerService).balance(h.ds.manager, code);
const withdraw = (u: TestUser, w: string, amountKobo: number, key: string) => api(h, u).post(`/wallets/${w}/withdraw`, { amountKobo }, { 'Idempotency-Key': key });
const runNow = (u: TestUser, key: string) => api(h, u).post('/splits/run-now', {}, { 'Idempotency-Key': key });

/** Ages a key and removes its stored response: what a crash between "money moved" and "response saved" leaves behind. */
const strand = (u: TestUser, key: string, ageMinutes: number) =>
  h.ds.query(`UPDATE idempotency_keys SET response = NULL, created_at = now() - ($3 || ' minutes')::interval WHERE user_id = $1 AND key = $2`, [u.user.id, key, String(ageMinutes)]);

async function fundedWallet(u: TestUser, amount: number) {
  const w = await api(h, u).post('/wallets', { name: 'Pot', category: 'SAVINGS' });
  const rule = await api(h, u).post('/rules', { name: 'Pot', destinationType: 'WALLET', destinationId: w.body.id, method: 'FIXED', value: amount, priority: 1 });
  expect((await api(h, u).post(`/rules/${rule.body.id}/activate`)).status).toBe(200);
  expect((await postWebhook(h, chargeSuccess(u.customerCode, amount * 2))).status).toBe(200);
  return w.body.id as string;
}

describe('stranded idempotency claims', () => {
  it('a recent unfinished claim is still "in progress"', async () => {
    const u = await createUser(h);
    const w = await fundedWallet(u, 50_000);
    const key = randomUUID();
    expect((await withdraw(u, w, 10_000, key)).status).toBe(200);
    await strand(u, key, 0);
    const again = await withdraw(u, w, 10_000, key);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('IN_PROGRESS');
  });

  it('a stale claim whose withdrawal already committed replays the original result and moves nothing', async () => {
    const u = await createUser(h);
    const w = await fundedWallet(u, 50_000);
    const key = randomUUID();
    const first = await withdraw(u, w, 10_000, key);
    expect(first.status).toBe(200);
    await strand(u, key, 10);

    const retry = await withdraw(u, w, 10_000, key);
    expect(retry.status).toBe(200);
    expect(retry.body.transactionId).toBe(first.body.transactionId);
    expect(await balance(accountCode.wallet(u.user.id, w))).toBe(40_000);
    expect(await h.ds.query(`SELECT count(*)::int AS n FROM wallet_withdrawals WHERE wallet_id = $1`, [w])).toEqual([{ n: 1 }]);
  });

  it('a stale claim that never moved money runs once, even when retried concurrently', async () => {
    const u = await createUser(h);
    const w = await fundedWallet(u, 50_000);
    const key = randomUUID();
    await h.ds.query(`INSERT INTO idempotency_keys (user_id, key, route, created_at) VALUES ($1, $2, $3, now() - interval '10 minutes')`, [u.user.id, key, `POST /wallets/${w}/withdraw 10000`]);

    const rs = await Promise.all([withdraw(u, w, 10_000, key), withdraw(u, w, 10_000, key), withdraw(u, w, 10_000, key)]);
    expect(rs.filter((r) => r.status === 200).length).toBeGreaterThanOrEqual(1);
    for (const r of rs) expect([200, 409]).toContain(r.status);
    expect(await balance(accountCode.wallet(u.user.id, w))).toBe(40_000);
    expect(await h.ds.query(`SELECT count(*)::int AS n FROM wallet_withdrawals WHERE wallet_id = $1`, [w])).toEqual([{ n: 1 }]);
  });

  it('a stale key reused with a different amount is still refused', async () => {
    const u = await createUser(h);
    const w = await fundedWallet(u, 50_000);
    const key = randomUUID();
    expect((await withdraw(u, w, 10_000, key)).status).toBe(200);
    await strand(u, key, 10);
    const other = await withdraw(u, w, 20_000, key);
    expect(other.status).toBe(422);
    expect(other.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    expect(await balance(accountCode.wallet(u.user.id, w))).toBe(40_000);
  });

  it('run-now: a stale claim whose split already committed returns that run and leaves later salary alone', async () => {
    const u = await createUser(h);
    const w = await api(h, u).post('/wallets', { name: 'Pot', category: 'SAVINGS' });
    const rule = await api(h, u).post('/rules', { name: 'Pot', destinationType: 'WALLET', destinationId: w.body.id, method: 'FIXED', value: 10_000, priority: 1 });
    // Pay in while the rule is a draft so nothing splits automatically, then activate.
    expect((await postWebhook(h, chargeSuccess(u.customerCode, 100_000))).status).toBe(200);
    expect((await api(h, u).post(`/rules/${rule.body.id}/activate`)).status).toBe(200);

    const key = randomUUID();
    const first = await runNow(u, key);
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect((await postWebhook(h, chargeSuccess(u.customerCode, 80_000))).status).toBe(200); // splits automatically
    const payments = await h.ds.getRepository(SalaryPayment).find({ where: { userId: u.user.id } });
    const runsBefore = await h.ds.getRepository(SplitRun).count({ where: { userId: u.user.id } });
    await strand(u, key, 10);

    const retry = await runNow(u, key);
    expect(retry.status, JSON.stringify(retry.body)).toBe(200);
    expect(retry.body.runId).toBe(first.body.runId);
    expect(await h.ds.getRepository(SplitRun).count({ where: { userId: u.user.id } })).toBe(runsBefore);
    expect(payments).toHaveLength(2);
  });
});

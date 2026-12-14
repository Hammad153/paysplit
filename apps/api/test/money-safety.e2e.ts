import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LedgerTransaction, SalaryPayment, SplitRun, SplitRunItem, Transfer, User } from '../src/entities';
import { SplitService } from '../src/modules/splits/split.service';
import { TransfersService } from '../src/modules/splits/transfers.service';
import { accountCode, LedgerService } from '../src/core/ledger.service';
import { api, bootApp, chargeSuccess, createUser, type Harness, postWebhook, sign, type TestUser, transferEvent } from './helpers/app';

/**
 * Money-safety suite: real Nest app, real Postgres (paysplit_test), real ledger and row locks.
 * Only the payment adapter's outbound calls are faked (see FakePaystackProvider); webhook signatures
 * are verified by the real Paystack adapter. Concurrency is real: parallel HTTP requests / service calls.
 */
let h: Harness;

beforeAll(async () => {
  h = await bootApp();
});
afterAll(async () => {
  await h?.close();
});

// ---------- small helpers over the real API and DB ----------

async function createWallet(u: TestUser, name: string) {
  const r = await api(h, u).post('/wallets', { name, category: 'SAVINGS' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}

let acctSeq = 1_000_000_000;
async function createBeneficiary(u: TestUser, name: string) {
  const r = await api(h, u).post('/beneficiaries', { bankCode: '058', accountNumber: String(++acctSeq), name, category: 'FAMILY' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}

interface RuleSpec {
  name: string;
  destinationType: 'WALLET' | 'BENEFICIARY';
  destinationId: string;
  method: 'FIXED' | 'PERCENT';
  value: number;
  priority: number;
}
async function createRule(u: TestUser, spec: RuleSpec, activate = true) {
  const r = await api(h, u).post('/rules', spec);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  if (activate) {
    const a = await api(h, u).post(`/rules/${r.body.id}/activate`);
    expect(a.status, JSON.stringify(a.body)).toBe(200);
  }
  return r.body as { id: string; createdAt: string };
}

async function payIn(u: TestUser, amountKobo: number, paidAt?: Date) {
  const r = await postWebhook(h, chargeSuccess(u.customerCode, amountKobo, paidAt));
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  const payments = await h.ds.getRepository(SalaryPayment).find({ where: { userId: u.user.id }, order: { createdAt: 'DESC' } });
  return payments[0]!;
}

const runNow = (u: TestUser, key = randomUUID()) => api(h, u).post('/splits/run-now', {}, { 'Idempotency-Key': key });
const balance = (code: string) => h.app.get(LedgerService).balance(h.ds.manager, code);
const runsFor = (paymentId: string) => h.ds.getRepository(SplitRun).find({ where: { salaryPaymentId: paymentId } });
const reversalsFor = (t: Transfer) => h.ds.getRepository(LedgerTransaction).count({ where: { transferId: t.id, kind: 'TRANSFER_REVERSAL' } });
const transferById = (id: string) => h.ds.getRepository(Transfer).findOneByOrFail({ id });

async function transfersOf(userId: string) {
  return h.ds.getRepository(Transfer).find({ where: { userId }, order: { reference: 'ASC' } });
}

// ---------- 1. duplicate salary webhook ----------

describe('1. duplicate salary webhook', () => {
  it('the same signed charge.success delivered 10 times concurrently books one payment and one credit', async () => {
    const u = await createUser(h);
    const raw = chargeSuccess(u.customerCode, 250_000_00);
    const responses = await Promise.all(Array.from({ length: 10 }, () => postWebhook(h, raw)));
    expect(responses.map((r) => r.status)).toEqual(Array(10).fill(200));

    const eventKey = `charge:${JSON.parse(raw).data.id}`;
    const events = await h.ds.query(`SELECT id, processed_at FROM provider_events WHERE provider = 'paystack' AND event_key = $1`, [eventKey]);
    expect(events).toHaveLength(1);
    expect(events[0].processed_at).not.toBeNull();

    const payments = await h.ds.getRepository(SalaryPayment).find({ where: { userId: u.user.id } });
    expect(payments).toHaveLength(1);
    expect(payments[0]!.amountKobo).toBe(250_000_00);
    const credits = await h.ds.getRepository(LedgerTransaction).find({ where: { userId: u.user.id, kind: 'PAY_IN' } });
    expect(credits).toHaveLength(1);
    expect(await balance(accountCode.salary(u.user.id))).toBe(250_000_00);
  });

  it('a wrong signature is refused with 401 and records nothing', async () => {
    const u = await createUser(h);
    const raw = chargeSuccess(u.customerCode, 10_000);
    const r = await postWebhook(h, raw, sign(raw, 'not-the-secret'));
    expect(r.status).toBe(401);
    // Signed bytes that differ from the sent bytes (re-serialised JSON) must also fail.
    const r2 = await postWebhook(h, raw.replace('"amount":10000', '"amount":99999999'), sign(raw));
    expect(r2.status).toBe(401);
    expect(await h.ds.getRepository(SalaryPayment).count({ where: { userId: u.user.id } })).toBe(0);
  });
});

// ---------- 2. one split run per salary payment ----------

describe('2. one split run per salary payment', () => {
  it('auto-split racing four run-now calls produces exactly one run', async () => {
    const u = await createUser(h);
    const w1 = await createWallet(u, 'Savings pot');
    const w2 = await createWallet(u, 'Rent pot');
    await createRule(u, { name: 'Save', destinationType: 'WALLET', destinationId: w1, method: 'FIXED', value: 30_000, priority: 1 });
    await createRule(u, { name: 'Rent', destinationType: 'WALLET', destinationId: w2, method: 'PERCENT', value: 5_000, priority: 2 });

    const raw = chargeSuccess(u.customerCode, 100_000);
    const results = await Promise.all([postWebhook(h, raw), runNow(u), runNow(u), runNow(u), runNow(u)]);
    expect(results[0]!.status).toBe(200);
    for (const r of results.slice(1)) {
      if (r.status === 200) expect(r.body.runId).toBeTruthy();
      else {
        expect(r.status).toBe(409);
        expect(['NOTHING_TO_SPLIT', 'ALREADY_SPLIT']).toContain(r.body.code);
      }
    }
    const payment = (await h.ds.getRepository(SalaryPayment).findOneByOrFail({ userId: u.user.id }));
    const runs = await runsFor(payment.id);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.allocatedKobo).toBe(80_000);
    expect(runs[0]!.allocatedKobo).toBeLessThanOrEqual(payment.amountKobo);
    expect(await balance(accountCode.salary(u.user.id))).toBe(20_000);
    expect(await balance(accountCode.wallet(u.user.id, w1))).toBe(30_000);
    expect(await balance(accountCode.wallet(u.user.id, w2))).toBe(50_000);
  });

  it('three direct executes, the sweep and four run-now calls on one unsplit payment produce exactly one run', async () => {
    const u = await createUser(h);
    const w = await createWallet(u, 'Emergency');
    // Rule left in DRAFT so the automatic attempt finds no active rule and the payment stays unsplit.
    const rule = await createRule(u, { name: 'Emergency', destinationType: 'WALLET', destinationId: w, method: 'PERCENT', value: 6_000, priority: 1 }, false);
    const payment = await payIn(u, 500_000);
    const after = await h.ds.getRepository(SalaryPayment).findOneByOrFail({ id: payment.id });
    expect(after.autoAttemptedAt).not.toBeNull();
    expect(after.autoSplitNote).toMatch(/no active rules/);
    expect(await runsFor(payment.id)).toHaveLength(0);

    expect((await api(h, u).post(`/rules/${rule.id}/activate`)).status).toBe(200);
    const splits = h.app.get(SplitService);
    const [executes, , http] = await Promise.all([
      Promise.allSettled([splits.execute(payment.id, 'AUTO'), splits.execute(payment.id, 'AUTO'), splits.execute(payment.id, 'MANUAL')]),
      splits.sweep(),
      Promise.all([runNow(u), runNow(u), runNow(u), runNow(u)]),
    ]);
    const winners = executes.filter((s) => s.status === 'fulfilled').length + http.filter((r) => r.status === 200).length;
    expect(winners).toBe(1);
    for (const s of executes) if (s.status === 'rejected') expect((s.reason as { code?: string }).code).toBe('ALREADY_SPLIT');
    for (const r of http) if (r.status !== 200) expect(['NOTHING_TO_SPLIT', 'ALREADY_SPLIT']).toContain(r.body.code);
    const runs = await runsFor(payment.id);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.allocatedKobo).toBe(300_000);
    expect(await balance(accountCode.salary(u.user.id))).toBe(200_000);
    expect(await balance(accountCode.wallet(u.user.id, w))).toBe(300_000);
  });
});

// ---------- 3. run-now Idempotency-Key ----------

describe('3. run-now Idempotency-Key', () => {
  it('five concurrent requests with one key make one run; a retry replays; new keys get NOTHING_TO_SPLIT', async () => {
    const u = await createUser(h);
    const w = await createWallet(u, 'Holiday');
    const rule = await createRule(u, { name: 'Holiday', destinationType: 'WALLET', destinationId: w, method: 'FIXED', value: 40_000, priority: 3 }, false);
    const payment = await payIn(u, 100_000);
    expect((await api(h, u).post(`/rules/${rule.id}/activate`)).status).toBe(200);

    const key = randomUUID();
    const rs = await Promise.all(Array.from({ length: 5 }, () => runNow(u, key)));
    const ok = rs.filter((r) => r.status === 200);
    expect(ok.length).toBeGreaterThanOrEqual(1);
    const original = ok[0]!.body;
    expect(original).toEqual({ runId: expect.any(String), status: 'SUCCESSFUL' });
    for (const r of rs) {
      if (r.status === 200) expect(r.body).toEqual(original);
      else {
        expect(r.status).toBe(409);
        expect(r.body.code).toBe('IN_PROGRESS');
      }
    }
    expect(await runsFor(payment.id)).toHaveLength(1);

    const retry = await runNow(u, key);
    expect(retry.status).toBe(200);
    expect(retry.body).toEqual(original);

    const fresh = await Promise.all([runNow(u), runNow(u), runNow(u)]);
    for (const r of fresh) {
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('NOTHING_TO_SPLIT');
    }
    expect(await h.ds.getRepository(SplitRun).count({ where: { userId: u.user.id } })).toBe(1);
    // Failed attempts release their key; only the original key keeps its stored response.
    const keys = await h.ds.query(`SELECT key, response FROM idempotency_keys WHERE user_id = $1`, [u.user.id]);
    expect(keys).toEqual([{ key, response: original }]);
    expect(await balance(accountCode.wallet(u.user.id, w))).toBe(40_000);
  });
});

// ---------- 5. allocation edge cases ----------

describe('5. allocation edge cases end to end', () => {
  it('fixed rule bigger than what is left is SKIPPED with the requested amount; percentages use the original salary', async () => {
    const u = await createUser(h);
    const [w1, w2, w3, w4] = [await createWallet(u, 'First'), await createWallet(u, 'Second'), await createWallet(u, 'Third'), await createWallet(u, 'Fourth')];
    await createRule(u, { name: 'Fixed sixty', destinationType: 'WALLET', destinationId: w1, method: 'FIXED', value: 60_000, priority: 1 });
    await createRule(u, { name: 'Half', destinationType: 'WALLET', destinationId: w2, method: 'PERCENT', value: 5_000, priority: 2 });
    await createRule(u, { name: 'Too big', destinationType: 'WALLET', destinationId: w3, method: 'FIXED', value: 150_000, priority: 3 });
    await createRule(u, { name: 'Ten percent', destinationType: 'WALLET', destinationId: w4, method: 'PERCENT', value: 1_000, priority: 4 });

    const payment = await payIn(u, 100_000);
    const [run] = await runsFor(payment.id);
    expect(run).toBeDefined();
    const items = await h.ds.getRepository(SplitRunItem).find({ where: { runId: run!.id }, order: { position: 'ASC' } });
    expect(items.map((i) => [i.destinationName, i.amountKobo, i.status])).toEqual([
      ['First', 60_000, 'SUCCESS'],
      // 50% of the ORIGINAL 100,000 (not of the 40,000 left) does not fit: skipped whole, not partially paid.
      ['Second', 50_000, 'SKIPPED_INSUFFICIENT_FUNDS'],
      ['Third', 150_000, 'SKIPPED_INSUFFICIENT_FUNDS'],
      // Later rules still run: 10% of 100,000.
      ['Fourth', 10_000, 'SUCCESS'],
    ]);
    expect(items[1]!.reason).toMatch(/insufficient funds/i);
    expect(run!.availableKobo).toBe(100_000);
    expect(run!.baseKobo).toBe(100_000);
    expect(run!.allocatedKobo).toBe(70_000);
    expect(run!.status).toBe('PARTIALLY_COMPLETED');
    expect(await balance(accountCode.salary(u.user.id))).toBe(30_000);
    expect(await balance(accountCode.wallet(u.user.id, w2))).toBe(0);
  });

  it('rounding never over-allocates: 100,001 kobo with 3 x 33.33%', async () => {
    const u = await createUser(h);
    const ws = [await createWallet(u, 'A pot'), await createWallet(u, 'B pot'), await createWallet(u, 'C pot')];
    for (const [i, w] of ws.entries())
      await createRule(u, { name: `Third ${i}`, destinationType: 'WALLET', destinationId: w, method: 'PERCENT', value: 3_333, priority: 1 });
    const payment = await payIn(u, 100_001);
    const [run] = await runsFor(payment.id);
    expect(run!.allocatedKobo).toBe(99_990);
    expect(run!.allocatedKobo).toBeLessThanOrEqual(100_001);
    for (const w of ws) expect(await balance(accountCode.wallet(u.user.id, w))).toBe(33_330);
    expect(await balance(accountCode.salary(u.user.id))).toBe(11);
  });

  it('priority ties are resolved by creation time (not id), and a lower priority number runs first', async () => {
    const u = await createUser(h);
    const first = await createWallet(u, 'Created first');
    const ruleA = await createRule(u, { name: 'Tie first', destinationType: 'WALLET', destinationId: first, method: 'FIXED', value: 600, priority: 5 });
    // Make the later rule's id sort BEFORE the earlier one, so an id tie-break would pick the wrong rule.
    let laterWallet = '';
    for (let i = 0; i < 40 && !laterWallet; i++) {
      const w = await createWallet(u, `Candidate ${i}`);
      const r = await createRule(u, { name: `Tie candidate ${i}`, destinationType: 'WALLET', destinationId: w, method: 'FIXED', value: 600, priority: 5 }, false);
      if (r.id < ruleA.id) {
        expect((await api(h, u).post(`/rules/${r.id}/activate`)).status).toBe(200);
        laterWallet = w;
      } else expect((await api(h, u).post(`/rules/${r.id}/pause`)).status).toBe(200);
    }
    expect(laterWallet, 'could not create a later rule with a smaller id').not.toBe('');
    const urgent = await createWallet(u, 'Urgent');
    await createRule(u, { name: 'Urgent', destinationType: 'WALLET', destinationId: urgent, method: 'FIXED', value: 300, priority: 1 });

    await payIn(u, 1_000);
    expect(await balance(accountCode.wallet(u.user.id, urgent))).toBe(300);
    expect(await balance(accountCode.wallet(u.user.id, first))).toBe(600);
    expect(await balance(accountCode.wallet(u.user.id, laterWallet))).toBe(0);
    expect(await balance(accountCode.salary(u.user.id))).toBe(100);
  });
});

// ---------- 6. transfers ----------

describe('6. transfer outcomes', () => {
  let u: TestUser;
  let transfers: Transfer[];
  const salaryBal = () => balance(accountCode.salary(u.user.id));

  beforeAll(async () => {
    u = await createUser(h);
    for (let i = 0; i < 8; i++) {
      const b = await createBeneficiary(u, `Relative ${i}`);
      await createRule(u, { name: `Support ${i}`, destinationType: 'BENEFICIARY', destinationId: b, method: 'FIXED', value: 10_000, priority: 1 });
    }
    await payIn(u, 100_000);
    transfers = await transfersOf(u.user.id);
    expect(transfers).toHaveLength(8);
    // The fake provider answers "pending", so every payout is in flight and the money sits in clearing.
    for (const t of transfers) expect(t.status).toBe('PROCESSING');
    expect(await salaryBal()).toBe(20_000);
  });

  it('a payout still queued when the account is disabled is never sent and its money returns', async () => {
    const svc = h.app.get(TransfersService);
    const t = transfers[7]!;
    await h.ds.getRepository(Transfer).update({ id: t.id }, { status: 'PENDING' });
    await h.ds.getRepository(User).update({ id: u.user.id }, { disabledAt: new Date() });
    const before = await salaryBal();
    const calls = h.provider.transferCalls.length;
    try {
      await Promise.all([svc.send(t.id), svc.send(t.id)]);
    } finally {
      await h.ds.getRepository(User).update({ id: u.user.id }, { disabledAt: null });
    }
    expect(h.provider.transferCalls.length).toBe(calls);
    expect((await h.ds.getRepository(Transfer).findOneByOrFail({ id: t.id })).status).toBe('FAILED');
    expect(await salaryBal()).toBe(before + t.amountKobo);
  });

  it('concurrent success and failed outcomes for one reference leave one terminal state and at most one reversal', async () => {
    const svc = h.app.get(TransfersService);
    const before = await salaryBal();
    const raced = transfers.slice(0, 3);
    await Promise.all(
      raced.flatMap((t) => [
        svc.apply(t.reference, { state: 'success', providerRef: 'TRF_ok' }, 'webhook'),
        svc.apply(t.reference, { state: 'failed', providerRef: null, reason: 'Bank declined' }, 'webhook'),
        svc.apply(t.reference, { state: 'success', providerRef: 'TRF_ok' }, 'send'),
        svc.apply(t.reference, { state: 'failed', providerRef: null, reason: 'Bank declined' }, 'reconcile'),
      ]),
    );
    let refunded = 0;
    for (const t of raced) {
      const now = await transferById(t.id);
      expect(['SUCCESS', 'FAILED']).toContain(now.status);
      const revs = await reversalsFor(now);
      expect(revs).toBe(now.status === 'FAILED' ? 1 : 0);
      refunded += revs * t.amountKobo;
      const item = await h.ds.getRepository(SplitRunItem).findOneByOrFail({ id: t.runItemId! });
      expect(item.status).toBe(now.status === 'SUCCESS' ? 'SUCCESS' : 'FAILED');
    }
    expect(await salaryBal()).toBe(before + refunded);
  });

  it('a late failed (not reversed) webhook after SUCCESS does not refund', async () => {
    const t = transfers[3]!;
    const before = await salaryBal();
    expect((await postWebhook(h, transferEvent('transfer.success', t.reference))).status).toBe(200);
    expect((await postWebhook(h, transferEvent('transfer.failed', t.reference, 'Late failure notice'))).status).toBe(200);
    const now = await transferById(t.id);
    expect(now.status).toBe('SUCCESS');
    expect(await reversalsFor(now)).toBe(0);
    expect(await salaryBal()).toBe(before);
  });

  it('a reversed webhook after SUCCESS refunds exactly once, even when delivered twice (and applied again directly)', async () => {
    const t = transfers[4]!;
    const before = await salaryBal();
    expect((await postWebhook(h, transferEvent('transfer.success', t.reference))).status).toBe(200);
    const raw = transferEvent('transfer.reversed', t.reference, 'Returned by the bank');
    const rs = await Promise.all([postWebhook(h, raw), postWebhook(h, raw)]);
    expect(rs.map((r) => r.status)).toEqual([200, 200]);
    // Bypass the event de-duplication: the state machine itself must not refund twice.
    const svc = h.app.get(TransfersService);
    await Promise.all([
      svc.apply(t.reference, { state: 'failed', providerRef: null, reason: 'Returned', reversed: true }, 'webhook'),
      svc.apply(t.reference, { state: 'failed', providerRef: null, reason: 'Returned', reversed: true }, 'webhook'),
    ]);
    const now = await transferById(t.id);
    expect(now.status).toBe('REVERSED');
    expect(await reversalsFor(now)).toBe(1);
    expect(await salaryBal()).toBe(before + t.amountKobo);
  });

  it('success racing reversed still refunds at most once', async () => {
    const t = transfers[5]!;
    const before = await salaryBal();
    const svc = h.app.get(TransfersService);
    await Promise.all([
      svc.apply(t.reference, { state: 'success', providerRef: 'TRF_ok' }, 'webhook'),
      svc.apply(t.reference, { state: 'failed', providerRef: null, reason: 'Returned', reversed: true }, 'webhook'),
      svc.apply(t.reference, { state: 'failed', providerRef: null, reason: 'Returned', reversed: true }, 'webhook'),
    ]);
    const now = await transferById(t.id);
    expect(['FAILED', 'REVERSED']).toContain(now.status);
    expect(await reversalsFor(now)).toBe(1);
    expect(await salaryBal()).toBe(before + t.amountKobo);
  });

  it('not_found past the attempt limit is held UNCONFIRMED and does NOT refund', async () => {
    const t = transfers[6]!;
    const before = await salaryBal();
    // Every resend times out, so the only answers we ever get are "unknown" and then "not found".
    h.provider.transferOutcomes.set(t.reference, () => ({ state: 'unknown', reason: 'timeout' }));
    const svc = h.app.get(TransfersService);
    for (let i = 0; i < 10; i++) {
      const cur = await transferById(t.id);
      if (cur.status === 'UNCONFIRMED' && cur.failureReason?.startsWith('Held for review')) break;
      await svc.apply(t.reference, { state: 'not_found' }, 'reconcile');
    }
    const now = await transferById(t.id);
    expect(now.status).toBe('UNCONFIRMED');
    expect(now.failureReason).toMatch(/Held for review/);
    expect(now.attempts).toBe(5);
    expect(h.provider.transferCalls.filter((r) => r === t.reference)).toHaveLength(5);
    expect(await reversalsFor(now)).toBe(0);
    expect(await salaryBal()).toBe(before);
    // One more "not found" changes nothing and still does not refund.
    await svc.apply(t.reference, { state: 'not_found' }, 'reconcile');
    expect((await transferById(t.id)).status).toBe('UNCONFIRMED');
    expect(await reversalsFor(now)).toBe(0);
  });
});

// ---------- 7. wallet withdraw ----------

/** Wallet withdraw with a fresh Idempotency-Key unless one is given. */
function withdraw(u: TestUser, w: string, amountKobo: number, key: string = randomUUID()) {
  return api(h, u).post(`/wallets/${w}/withdraw`, { amountKobo }, { 'Idempotency-Key': key });
}

describe('7. wallet withdraw (move to salary)', () => {
  it('two concurrent withdrawals whose sum exceeds the balance: exactly one succeeds', async () => {
    const u = await createUser(h);
    const w = await createWallet(u, 'Rainy day');
    await createRule(u, { name: 'Rainy day', destinationType: 'WALLET', destinationId: w, method: 'FIXED', value: 70_000, priority: 1 });
    await payIn(u, 100_000);
    expect(await balance(accountCode.wallet(u.user.id, w))).toBe(70_000);

    const rs = await Promise.all([withdraw(u, w, 50_000), withdraw(u, w, 40_000)]);
    const ok = rs.filter((r) => r.status === 200);
    const refused = rs.filter((r) => r.status !== 200);
    expect(ok).toHaveLength(1);
    expect(refused).toHaveLength(1);
    expect(refused[0]!.status).toBe(422);
    expect(refused[0]!.body.code).toBe('INSUFFICIENT_FUNDS');
    const walletBal = await balance(accountCode.wallet(u.user.id, w));
    expect([20_000, 30_000]).toContain(walletBal);
    expect(walletBal + (await balance(accountCode.salary(u.user.id)))).toBe(100_000);
  });

  it('many concurrent withdrawals that all fit each succeed once and never overdraw', async () => {
    const u = await createUser(h);
    const w = await createWallet(u, 'Small change');
    await createRule(u, { name: 'Small change', destinationType: 'WALLET', destinationId: w, method: 'FIXED', value: 1_000, priority: 1 });
    await payIn(u, 1_000);
    const rs = await Promise.all(Array.from({ length: 15 }, () => withdraw(u, w, 100)));
    const ok = rs.filter((r) => r.status === 200).length;
    for (const r of rs) if (r.status !== 200) expect(r.body.code, JSON.stringify(r.body)).toBe('INSUFFICIENT_FUNDS');
    expect(ok).toBe(10);
    expect(await balance(accountCode.wallet(u.user.id, w))).toBe(0);
    expect(await h.ds.query(`SELECT count(*)::int AS n FROM wallet_withdrawals WHERE wallet_id = $1`, [w])).toEqual([{ n: 10 }]);
  });

  it('withdraw: the same Idempotency-Key replays, never moves money twice, and refuses a different amount', async () => {
    const u = await createUser(h);
    const w = await createWallet(u, 'Replay');
    await createRule(u, { name: 'Replay', destinationType: 'WALLET', destinationId: w, method: 'FIXED', value: 1_000, priority: 1 });
    await payIn(u, 1_000);
    const key = randomUUID();
    const rs = await Promise.all(Array.from({ length: 5 }, () => withdraw(u, w, 300, key)));
    const ok = rs.filter((r) => r.status === 200);
    for (const r of rs) if (r.status !== 200) expect(r.body.code).toBe('IN_PROGRESS');
    expect(ok.length).toBeGreaterThanOrEqual(1);
    expect(new Set(ok.map((r) => r.body.transactionId)).size).toBe(1);
    const again = await withdraw(u, w, 300, key);
    expect(again.status).toBe(200);
    expect(again.body.transactionId).toBe(ok[0]!.body.transactionId);
    expect(await balance(accountCode.wallet(u.user.id, w))).toBe(700);
    const other = await withdraw(u, w, 200, key);
    expect(other.status).toBe(422);
    expect(other.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const missing = await api(h, u).post(`/wallets/${w}/withdraw`, { amountKobo: 100 });
    expect(missing.status).toBe(400);
    expect(await balance(accountCode.wallet(u.user.id, w))).toBe(700);
  });

  it('two withdrawals from one wallet in the same millisecond both succeed (no reference collision)', async () => {
    const u = await createUser(h);
    const w = await createWallet(u, 'Same tick');
    await createRule(u, { name: 'Same tick', destinationType: 'WALLET', destinationId: w, method: 'FIXED', value: 1_000, priority: 1 });
    await payIn(u, 1_000);
    const frozen = vi.spyOn(Date, 'now').mockReturnValue(1_797_000_000_000);
    try {
      const first = await withdraw(u, w, 100);
      const second = await withdraw(u, w, 100);
      expect(first.status, JSON.stringify(first.body)).toBe(200);
      expect(second.status, JSON.stringify(second.body)).toBe(200);
    } finally {
      frozen.mockRestore();
    }
    expect(await balance(accountCode.wallet(u.user.id, w))).toBe(800);
  });
});

// ---------- 8. KYC gate ----------

describe('8. KYC gate (server side)', () => {
  it('a non-approved user cannot activate a rule, run a split or withdraw', async () => {
    const u = await createUser(h, 'PENDING_REVIEW');
    const w = await createWallet(u, 'Blocked');
    const rule = await createRule(u, { name: 'Blocked', destinationType: 'WALLET', destinationId: w, method: 'FIXED', value: 100, priority: 1 }, false);
    const activate = await api(h, u).post(`/rules/${rule.id}/activate`);
    expect(activate.status).toBe(403);
    expect(activate.body.code).toBe('KYC_REQUIRED');
    const run = await runNow(u);
    expect(run.status).toBe(403);
    expect(run.body.code).toBe('KYC_REQUIRED');
    const wd = await withdraw(u, w, 100);
    expect(wd.status).toBe(403);
    expect(wd.body.code).toBe('KYC_REQUIRED');
    expect(await h.ds.query(`SELECT status FROM split_rules WHERE id = $1`, [rule.id])).toEqual([{ status: 'DRAFT' }]);
  });

  it('a user whose verification lapses after money arrived is blocked at once, and auto-split does not run', async () => {
    const u = await createUser(h);
    const w = await createWallet(u, 'Locked pot');
    await createRule(u, { name: 'Locked pot', destinationType: 'WALLET', destinationId: w, method: 'FIXED', value: 5_000, priority: 1 });
    await payIn(u, 10_000);
    expect(await balance(accountCode.wallet(u.user.id, w))).toBe(5_000);

    await h.ds.getRepository(User).update({ id: u.user.id }, { kycStatus: 'REVERIFICATION_REQUIRED' });
    const wd = await withdraw(u, w, 1_000);
    expect(wd.status).toBe(403);
    expect((await runNow(u)).status).toBe(403);
    expect(await balance(accountCode.wallet(u.user.id, w))).toBe(5_000);

    const p = await payIn(u, 10_000);
    expect(await runsFor(p.id)).toHaveLength(0);
    expect((await h.ds.getRepository(SalaryPayment).findOneByOrFail({ id: p.id })).autoSplitNote).toMatch(/identity verification/);
  });
});

// ---------- 4. ledger invariants (runs last, over everything the scenarios above did) ----------

describe('4. ledger invariants after all scenarios', () => {
  it('every ledger transaction balances to zero and has at least two postings', async () => {
    expect(await h.ds.query(`SELECT count(*)::int AS n FROM ledger_transactions`)).not.toEqual([{ n: 0 }]);
    const unbalanced = await h.ds.query(
      `SELECT t.reference, COALESCE(SUM(e.amount_kobo),0)::bigint AS s, count(e.id)::int AS n
         FROM ledger_transactions t LEFT JOIN ledger_entries e ON e.transaction_id = t.id
        GROUP BY t.id HAVING COALESCE(SUM(e.amount_kobo),0) <> 0 OR count(e.id) < 2`,
    );
    expect(unbalanced).toEqual([]);
    expect(await h.ds.query(`SELECT COALESCE(SUM(amount_kobo),0)::bigint AS s FROM ledger_entries`)).toEqual([{ s: '0' }]);
  });

  it('no user account is negative and every balance equals the sum of its postings', async () => {
    expect(await h.ds.query(`SELECT code, balance_kobo FROM ledger_accounts WHERE user_id IS NOT NULL AND balance_kobo < 0`)).toEqual([]);
    const drift = await h.ds.query(
      `SELECT a.code, a.balance_kobo, COALESCE(SUM(e.amount_kobo),0)::bigint AS posted
         FROM ledger_accounts a LEFT JOIN ledger_entries e ON e.account_id = a.id
        GROUP BY a.id HAVING a.balance_kobo <> COALESCE(SUM(e.amount_kobo),0)`,
    );
    expect(drift).toEqual([]);
  });

  it('per user: salary + wallets + in-flight transfers + paid-out transfers equals total paid in', async () => {
    const rows: { user_id: string; paid_in: string; held: string; in_flight: string; paid_out: string }[] = await h.ds.query(
      `SELECT u.id AS user_id,
              (SELECT COALESCE(SUM(amount_kobo),0) FROM salary_payments p WHERE p.user_id = u.id)::bigint AS paid_in,
              (SELECT COALESCE(SUM(balance_kobo),0) FROM ledger_accounts a WHERE a.user_id = u.id)::bigint AS held,
              (SELECT COALESCE(SUM(amount_kobo),0) FROM transfers t WHERE t.user_id = u.id AND t.status IN ('PENDING','PROCESSING','UNCONFIRMED'))::bigint AS in_flight,
              (SELECT COALESCE(SUM(amount_kobo),0) FROM transfers t WHERE t.user_id = u.id AND t.status = 'SUCCESS')::bigint AS paid_out
         FROM users u`,
    );
    expect(rows.length).toBeGreaterThan(5);
    for (const r of rows) expect(Number(r.held) + Number(r.in_flight) + Number(r.paid_out), `user ${r.user_id}`).toBe(Number(r.paid_in));
    // The system side mirrors it: clearing = paid out + in flight - paid in = -(what users still hold).
    const [g] = await h.ds.query(
      `SELECT (SELECT COALESCE(SUM(balance_kobo),0) FROM ledger_accounts WHERE user_id IS NOT NULL)::bigint AS held,
              (SELECT COALESCE(SUM(amount_kobo),0) FROM salary_payments)::bigint AS paid_in,
              (SELECT COALESCE(SUM(amount_kobo),0) FROM transfers WHERE status IN ('PENDING','PROCESSING','UNCONFIRMED','SUCCESS'))::bigint AS left_users,
              (SELECT COALESCE(SUM(balance_kobo),0) FROM ledger_accounts WHERE user_id IS NULL)::bigint AS system`,
    );
    expect(Number(g.system)).toBe(Number(g.left_users) - Number(g.paid_in));
    expect(Number(g.system)).toBe(-Number(g.held));
  });

  it('every salary payment has at most one split run and no run allocates more than its salary', async () => {
    expect(await h.ds.query(`SELECT salary_payment_id FROM split_runs GROUP BY 1 HAVING count(*) > 1`)).toEqual([]);
    expect(await h.ds.query(`SELECT id FROM split_runs WHERE allocated_kobo > base_kobo OR allocated_kobo > available_kobo`)).toEqual([]);
    expect(await h.ds.query(`SELECT t.id FROM transfers t GROUP BY t.id HAVING (SELECT count(*) FROM ledger_transactions l WHERE l.transfer_id = t.id AND l.kind = 'TRANSFER_REVERSAL') > 1`)).toEqual([]);
  });
});

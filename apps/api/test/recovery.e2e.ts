import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { JobsService } from '../src/core/jobs.service';
import { ProviderEvent, SalaryPayment, Transfer } from '../src/entities';
import { TransfersService } from '../src/modules/splits/transfers.service';
import { accountCode } from '../src/core/ledger.service';
import { api, bootApp, chargeSuccess, createUser, type Harness, postWebhook, type TestUser } from './helpers/app';

/**
 * Recovery suite: failures between "money committed" and "provider told us the outcome" must heal
 * without a human and without paying out twice.
 */
let h: Harness;

beforeAll(async () => {
  h = await bootApp();
});
afterAll(async () => {
  await h?.close();
});

async function userWithOnePayout(): Promise<{ u: TestUser; transfer: Transfer }> {
  const u = await createUser(h);
  const ben = await api(h, u).post('/beneficiaries', { bankCode: '058', accountNumber: String(2_000_000_000 + Math.floor(Math.random() * 1e8)), name: 'Mum', category: 'FAMILY' });
  expect(ben.status, JSON.stringify(ben.body)).toBe(201);
  const rule = await api(h, u).post('/rules', { name: 'Mum', destinationType: 'BENEFICIARY', destinationId: ben.body.id, method: 'FIXED', value: 10_000, priority: 1 });
  expect(rule.status, JSON.stringify(rule.body)).toBe(201);
  expect((await api(h, u).post(`/rules/${rule.body.id}/activate`)).status).toBe(200);
  const hook = await postWebhook(h, chargeSuccess(u.customerCode, 50_000));
  expect(hook.status).toBe(200);
  const transfer = await h.ds.getRepository(Transfer).findOneByOrFail({ userId: u.user.id });
  return { u, transfer };
}

describe('payout recovery', () => {
  it('a payout stranded in PROCESSING with no check time is picked up by reconciliation', async () => {
    const { transfer } = await userWithOnePayout();
    // Simulate a worker that died right after claiming the transfer, before recording any outcome.
    await h.ds.query(`UPDATE transfers SET status = 'PROCESSING', next_check_at = NULL, updated_at = now() - interval '30 minutes' WHERE id = $1`, [transfer.id]);
    h.provider.verifyOutcomes.set(transfer.reference, () => ({ state: 'success', providerRef: 'TRF_recovered' }));

    await h.app.get(TransfersService).reconcile();

    const after = await h.ds.getRepository(Transfer).findOneByOrFail({ id: transfer.id });
    expect(after.status).toBe('SUCCESS');
  });

  it('claiming a payout always schedules a follow-up check, even if the provider call throws', async () => {
    const { transfer } = await userWithOnePayout();
    await h.ds.query(`UPDATE transfers SET status = 'PENDING', next_check_at = NULL WHERE id = $1`, [transfer.id]);
    const spy = vi.spyOn(h.provider, 'transfer').mockRejectedValueOnce(new Error('process died mid-call'));

    await expect(h.app.get(TransfersService).send(transfer.id)).rejects.toThrow('process died');
    spy.mockRestore();

    const after = await h.ds.getRepository(Transfer).findOneByOrFail({ id: transfer.id });
    expect(after.status).toBe('PROCESSING');
    expect(after.nextCheckAt).not.toBeNull();
  });
});

describe('webhook redelivery', () => {
  it('a redelivered webhook is processed if the first delivery was stored but never queued', async () => {
    const u = await createUser(h);
    const raw = chargeSuccess(u.customerCode, 75_000);
    const enqueue = vi.spyOn(h.app.get(JobsService), 'enqueue').mockRejectedValueOnce(new Error('redis unavailable'));

    const first = await postWebhook(h, raw);
    expect(first.status).toBe(200); // stored and acknowledged; processing is recovered later
    enqueue.mockRestore();
    expect(await h.ds.getRepository(SalaryPayment).count({ where: { userId: u.user.id } })).toBe(0);

    const second = await postWebhook(h, raw);
    expect(second.status).toBe(200);

    expect(await h.ds.getRepository(SalaryPayment).count({ where: { userId: u.user.id } })).toBe(1);
    const events = await h.ds.getRepository(ProviderEvent).find({ where: { provider: 'paystack' } });
    expect(events.filter((e) => e.processedAt === null)).toHaveLength(0);
  });

  it('delivering the same webhook many times books the salary once', async () => {
    const u = await createUser(h);
    const raw = chargeSuccess(u.customerCode, 20_000);
    const results = await Promise.all(Array.from({ length: 5 }, () => postWebhook(h, raw)));
    for (const r of results) expect(r.status).toBe(200);
    expect(await h.ds.getRepository(SalaryPayment).count({ where: { userId: u.user.id } })).toBe(1);
    const salary = await h.ds.query(`SELECT balance_kobo FROM ledger_accounts WHERE code = $1`, [accountCode.salary(u.user.id)]);
    expect(Number(salary[0].balance_kobo)).toBe(20_000);
  });
});

describe('payout retries never create a second payout', () => {
  it('an ambiguous answer is reconciled and any resend reuses the same provider reference', async () => {
    const u = await createUser(h);
    const ben = await api(h, u).post('/beneficiaries', { bankCode: '058', accountNumber: String(3_000_000_000 + Math.floor(Math.random() * 1e8)), name: 'Dad', category: 'FAMILY' });
    const rule = await api(h, u).post('/rules', { name: 'Dad', destinationType: 'BENEFICIARY', destinationId: ben.body.id, method: 'FIXED', value: 10_000, priority: 1 });
    expect((await api(h, u).post(`/rules/${rule.body.id}/activate`)).status).toBe(200);
    const calls = h.provider.transferCalls.length;
    vi.spyOn(h.provider, 'transfer').mockImplementationOnce(async (i) => {
      h.provider.transferCalls.push(i.reference);
      return { state: 'unknown', reason: 'timeout' };
    });
    expect((await postWebhook(h, chargeSuccess(u.customerCode, 50_000))).status).toBe(200);
    const t = await h.ds.getRepository(Transfer).findOneByOrFail({ userId: u.user.id });
    expect(t.status).toBe('UNCONFIRMED');

    // The provider has no record: resending is safe, and must use the very same reference.
    h.provider.verifyOutcomes.set(t.reference, () => ({ state: 'not_found' }));
    await h.ds.query(`UPDATE transfers SET next_check_at = now() - interval '1 minute' WHERE id = $1`, [t.id]);
    await h.app.get(TransfersService).reconcile();

    const sent = h.provider.transferCalls.slice(calls);
    expect(sent).toEqual([t.reference, t.reference]);
    expect(new Set(sent).size).toBe(1);
    vi.restoreAllMocks();
  });

  it('once the provider reports success, further reconciliation sends nothing', async () => {
    const { transfer } = await userWithOnePayout();
    h.provider.verifyOutcomes.set(transfer.reference, () => ({ state: 'success', providerRef: 'TRF_done' }));
    await h.ds.query(`UPDATE transfers SET next_check_at = now() - interval '1 minute' WHERE id = $1`, [transfer.id]);
    await h.app.get(TransfersService).reconcile();
    const before = h.provider.transferCalls.length;
    await h.app.get(TransfersService).reconcile();
    await h.app.get(TransfersService).apply(transfer.reference, { state: 'not_found' }, 'reconcile');
    expect(h.provider.transferCalls.length).toBe(before);
    expect((await h.ds.getRepository(Transfer).findOneByOrFail({ id: transfer.id })).status).toBe('SUCCESS');
  });
});

describe('simulated pay-ins are never presented as provider money', () => {
  it('admin test pay-ins are labelled ADMIN_TEST, and excluded from confirmed salary totals', async () => {
    const { User } = await import('../src/entities');
    const { AdminService } = await import('../src/modules/admin/admin.service');
    const admin = await h.ds.getRepository(User).save(h.ds.getRepository(User).create({ email: `admin-${Date.now()}@example.test`, passwordHash: null, firstName: 'A', lastName: 'D', emailVerifiedAt: new Date(), role: 'ADMIN', kycStatus: 'APPROVED' }));
    const u = await createUser(h);
    const svc = h.app.get(AdminService);
    const before = (await svc.stats(admin)).salaryReceivedKobo;

    expect((await postWebhook(h, chargeSuccess(u.customerCode, 40_000))).status).toBe(200);
    await svc.testPayIn(admin, { userId: u.user.id, amountKobo: 900_000 }, 'staging', null, false);

    const rows = await h.ds.getRepository(SalaryPayment).find({ where: { userId: u.user.id }, order: { createdAt: 'ASC' } });
    expect(rows.map((r) => [r.source, r.amountKobo])).toEqual([['PROVIDER', 40_000], ['ADMIN_TEST', 900_000]]);
    expect((await svc.stats(admin)).salaryReceivedKobo - before).toBe(40_000);
  });
});

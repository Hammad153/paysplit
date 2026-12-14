import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { JobsService } from '../src/core/jobs.service';
import { CollectionAccount, ProviderEvent, SalaryPayment } from '../src/entities';
import { EventsService } from '../src/modules/splits/events.service';
import { bootApp, chargeSuccess, createUser, type Harness, postWebhook } from './helpers/app';

/**
 * Provider events are stored before they are processed. Whatever goes wrong in between (queue down,
 * worker killed, account not yet recorded) must heal from our own database, with no provider redelivery,
 * and recovery must never credit an account twice.
 */
let h: Harness;
beforeAll(async () => {
  h = await bootApp();
});
afterAll(async () => {
  await h?.close();
});

const payments = (userId: string) => h.ds.getRepository(SalaryPayment).count({ where: { userId } });
const events = () => h.app.get(EventsService);

function dvaAssigned(customerCode: string, accountNumber: string) {
  return JSON.stringify({
    event: 'dedicatedaccount.assign.success',
    data: { customer: { customer_code: customerCode }, dedicated_account: { account_number: accountNumber, account_name: 'PAYSPLIT/TEST', bank: { name: 'Test Bank' } } },
  });
}

describe('event recovery sweep', () => {
  it('credits an event that was stored but never queued, without any redelivery', async () => {
    const u = await createUser(h);
    const enqueue = vi.spyOn(h.app.get(JobsService), 'enqueue').mockRejectedValueOnce(new Error('redis down'));
    const hook = await postWebhook(h, chargeSuccess(u.customerCode, 60_000));
    enqueue.mockRestore();
    expect(hook.status).toBe(200); // acknowledged: the event is stored and the sweep recovers it
    expect(await payments(u.user.id)).toBe(0);

    await events().sweep(0);
    expect(await payments(u.user.id)).toBe(1);
  });

  it('never credits twice when sweeps and direct processing race', async () => {
    const u = await createUser(h);
    const enqueue = vi.spyOn(h.app.get(JobsService), 'enqueue').mockRejectedValueOnce(new Error('redis down'));
    await postWebhook(h, chargeSuccess(u.customerCode, 33_000));
    enqueue.mockRestore();
    const [ev] = await h.ds.getRepository(ProviderEvent).find({ order: { createdAt: 'DESC' }, take: 1 });

    await Promise.allSettled([events().sweep(0), events().sweep(0), events().process(ev!.id), events().process(ev!.id)]);
    await events().sweep(0);
    expect(await payments(u.user.id)).toBe(1);
    const salary = await h.ds.query(`SELECT balance_kobo FROM ledger_accounts WHERE code = $1`, [`user:${u.user.id}:salary`]);
    expect(Number(salary[0].balance_kobo)).toBe(33_000);
  });

  it('keeps a payment for an unknown customer recoverable and credits it once the account exists', async () => {
    const code = `CUS_late_${randomUUID().slice(0, 8)}`;
    const hook = await postWebhook(h, chargeSuccess(code, 45_000));
    expect(hook.status).toBe(200);
    const pending = await h.ds.query(`SELECT id, processed_at FROM provider_events WHERE payload->'data'->'customer'->>'customer_code' = $1`, [code]);
    expect(pending).toHaveLength(1);
    expect(pending[0].processed_at).toBeNull();

    // The account is recorded afterwards (provisioning finished late).
    const u = await createUser(h);
    await h.ds.query(`UPDATE collection_accounts SET provider_customer_code = $1 WHERE user_id = $2`, [code, u.user.id]);
    await events().sweep(0);
    await events().sweep(0);
    expect(await payments(u.user.id)).toBe(1);
  });

  it('abandons an unrecoverable event after a week, visibly, instead of retrying forever', async () => {
    const code = `CUS_never_${randomUUID().slice(0, 8)}`;
    await postWebhook(h, chargeSuccess(code, 10_000));
    await h.ds.query(`UPDATE provider_events SET created_at = now() - interval '8 days' WHERE payload->'data'->'customer'->>'customer_code' = $1`, [code]);
    await events().sweep(0);
    const rows = await h.ds.query(`SELECT processed_at, error FROM provider_events WHERE payload->'data'->'customer'->>'customer_code' = $1`, [code]);
    expect(rows[0].processed_at).not.toBeNull();
    expect(rows[0].error).toMatch(/abandon/i);
  });
});

describe('collection account assignment race', () => {
  it('an assignment webhook that arrives before the customer reference is saved is applied once it is', async () => {
    const u = await createUser(h);
    const code = `CUS_race_${randomUUID().slice(0, 8)}`;
    await h.ds.query(`UPDATE collection_accounts SET provider_customer_code = NULL, status = 'PENDING', account_number = NULL WHERE user_id = $1`, [u.user.id]);

    const hook = await postWebhook(h, dvaAssigned(code, '0123456789'));
    expect(hook.status).toBe(200);
    expect((await h.ds.getRepository(CollectionAccount).findOneByOrFail({ userId: u.user.id })).status).toBe('PENDING');

    await h.ds.query(`UPDATE collection_accounts SET provider_customer_code = $1 WHERE user_id = $2`, [code, u.user.id]);
    await events().sweep(0);
    const acc = await h.ds.getRepository(CollectionAccount).findOneByOrFail({ userId: u.user.id });
    expect(acc.status).toBe('ACTIVE');
    expect(acc.accountNumber).toBe('0123456789');
  });

  it('a redelivered failure event with an identical body is deduplicated', async () => {
    const raw = JSON.stringify({ event: 'dedicatedaccount.assign.failed', data: { customer: { customer_code: `CUS_f_${randomUUID().slice(0, 8)}` } } });
    expect((await postWebhook(h, raw)).status).toBe(200);
    expect((await postWebhook(h, raw)).status).toBe(200);
    const rows = await h.ds.query(`SELECT count(*)::int AS n FROM provider_events WHERE type = 'collection_account.failed' AND payload::text = $1::jsonb::text`, [raw]);
    expect(rows[0].n).toBe(1);
  });
});

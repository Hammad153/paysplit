import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import IORedis from 'ioredis';
import { Queue } from 'bullmq';
import { JOB, JobsService } from '../src/core/jobs.service';
import { SalaryPayment, SplitRun, Transfer } from '../src/entities';
import { accountCode, LedgerService } from '../src/core/ledger.service';
import { EventsService } from '../src/modules/splits/events.service';
import { api, bootApp, chargeSuccess, createUser, type Harness, postWebhook, QUEUE_REDIS_URL, type TestUser } from './helpers/app';

/**
 * Real Redis and the real BullMQ worker: no inline execution. Runs against database 5 of the local test
 * Redis (docker compose, port 6390), which is emptied first. These are local-adapter tests (fake Paystack
 * outbound calls); they say nothing about live provider behaviour.
 */
const redis = new IORedis(QUEUE_REDIS_URL, { maxRetriesPerRequest: 1 });
let queue: Queue;
const openApps: Harness[] = [];

async function waitFor<T>(read: () => Promise<T>, done: (v: T) => boolean, what: string, ms = 20_000): Promise<T> {
  const end = Date.now() + ms;
  let last = await read();
  while (!done(last)) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 150));
    last = await read();
  }
  return last;
}

const boot = async (o: Parameters<typeof bootApp>[0]) => {
  const h = await bootApp({ realQueue: true, ...o });
  openApps.push(h);
  return h;
};
const payments = (h: Harness, userId: string) => h.ds.getRepository(SalaryPayment).count({ where: { userId } });
const runs = (h: Harness, userId: string) => h.ds.getRepository(SplitRun).find({ where: { userId } });

async function userWithWalletRule(h: Harness, amount: number, activate = true): Promise<{ u: TestUser; wallet: string; rule: string }> {
  const u = await createUser(h);
  const w = await api(h, u).post('/wallets', { name: 'Pot', category: 'SAVINGS' });
  const r = await api(h, u).post('/rules', { name: 'Pot', destinationType: 'WALLET', destinationId: w.body.id, method: 'FIXED', value: amount, priority: 1 });
  if (activate) expect((await api(h, u).post(`/rules/${r.body.id}/activate`)).status).toBe(200);
  return { u, wallet: w.body.id, rule: r.body.id };
}

beforeAll(async () => {
  expect(new URL(QUEUE_REDIS_URL).hostname).toBe('localhost');
  await redis.flushdb();
  queue = new Queue('paysplit', { connection: new IORedis(QUEUE_REDIS_URL, { maxRetriesPerRequest: null }) });
});
afterAll(async () => {
  for (const h of openApps.reverse()) await h.close().catch(() => undefined);
  await queue.close();
  await redis.quit();
});

describe('worker with a real queue', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await boot({});
  });

  it('registers every repeatable scheduler at startup', async () => {
    const ids = (await waitFor(() => queue.getJobSchedulers(), (s) => s.length >= 5, 'schedulers')).map((s) => s.key);
    expect(ids).toEqual(expect.arrayContaining(['sweep', 'sweep-events', 'reconcile', 'reminders', 'monthly']));
  });

  it('books a confirmed salary through the queue and splits it automatically, once', async () => {
    const { u, wallet } = await userWithWalletRule(h, 10_000);
    expect((await postWebhook(h, chargeSuccess(u.customerCode, 50_000))).status).toBe(200);
    const [run] = await waitFor(() => runs(h, u.user.id), (r) => r.length === 1 && r[0]!.status === 'SUCCESSFUL', 'automatic split');
    expect(run!.trigger).toBe('AUTO');
    expect(await h.app.get(LedgerService).balance(h.ds.manager, accountCode.wallet(u.user.id, wallet))).toBe(10_000);
    expect(await h.app.get(LedgerService).balance(h.ds.manager, accountCode.salary(u.user.id))).toBe(40_000);
  });

  it('collapses duplicate jobs and credits a repeatedly delivered salary once', async () => {
    const { u } = await userWithWalletRule(h, 5_000);
    const raw = chargeSuccess(u.customerCode, 20_000);
    const rs = await Promise.all([postWebhook(h, raw), postWebhook(h, raw), postWebhook(h, raw)]);
    for (const r of rs) expect(r.status).toBe(200);
    await waitFor(() => runs(h, u.user.id), (r) => r.length === 1, 'split');
    const [ev] = await h.ds.query(`SELECT id FROM provider_events WHERE payload->'data'->'customer'->>'customer_code' = $1`, [u.customerCode]);
    const jobs = h.app.get(JobsService);
    await Promise.all([jobs.enqueue(JOB.processEvent, { eventId: ev.id }, { jobId: 'dup-1' }), jobs.enqueue(JOB.processEvent, { eventId: ev.id }, { jobId: 'dup-1' }), jobs.enqueue(JOB.processEvent, { eventId: ev.id }, { jobId: 'dup-2' })]);
    await new Promise((r) => setTimeout(r, 1500));
    expect(await payments(h, u.user.id)).toBe(1);
    expect(await runs(h, u.user.id)).toHaveLength(1);
    expect(await queue.getJob('dup-1').then((j) => (j ? 1 : 0))).toBe(1);
  });

  it('reconciles an unconfirmed payout when the worker runs the reconcile job', async () => {
    const u = await createUser(h);
    const ben = await api(h, u).post('/beneficiaries', { bankCode: '058', accountNumber: '4000000001', name: 'Sis', category: 'FAMILY' });
    const rule = await api(h, u).post('/rules', { name: 'Sis', destinationType: 'BENEFICIARY', destinationId: ben.body.id, method: 'FIXED', value: 10_000, priority: 1 });
    expect((await api(h, u).post(`/rules/${rule.body.id}/activate`)).status).toBe(200);
    expect((await postWebhook(h, chargeSuccess(u.customerCode, 30_000))).status).toBe(200);
    const t = await waitFor(() => h.ds.getRepository(Transfer).findOneBy({ userId: u.user.id }), (x) => x?.status === 'PROCESSING', 'payout sent');
    h.provider.verifyOutcomes.set(t!.reference, () => ({ state: 'success', providerRef: 'TRF_ok' }));
    await h.ds.query(`UPDATE transfers SET next_check_at = now() - interval '1 minute' WHERE id = $1`, [t!.id]);
    await h.app.get(JobsService).enqueue(JOB.reconcileTransfers, {}, { jobId: `rec-${Date.now()}` });
    await waitFor(() => h.ds.getRepository(Transfer).findOneByOrFail({ id: t!.id }), (x) => x.status === 'SUCCESS', 'reconciliation');
  });

  it('never double-runs a split when many sweeps race on one unsplit salary', async () => {
    const { u, rule } = await userWithWalletRule(h, 7_000, false);
    expect((await postWebhook(h, chargeSuccess(u.customerCode, 25_000))).status).toBe(200);
    await waitFor(() => payments(h, u.user.id), (n) => n === 1, 'salary booked');
    expect(await runs(h, u.user.id)).toHaveLength(0);
    expect((await api(h, u).post(`/rules/${rule}/activate`)).status).toBe(200);
    // The automatic attempt already happened (and found no active rule); only the sweep can pick it up now.
    await h.ds.query(`UPDATE salary_payments SET auto_attempted_at = NULL, created_at = now() - interval '5 minutes' WHERE user_id = $1`, [u.user.id]);
    const jobs = h.app.get(JobsService);
    await Promise.all(Array.from({ length: 6 }, (_, i) => jobs.enqueue(JOB.sweepUnsplit, {}, { jobId: `race-${Date.now()}-${i}` })));
    await waitFor(() => runs(h, u.user.id), (r) => r.length >= 1, 'sweep split');
    await new Promise((r) => setTimeout(r, 2000));
    expect(await runs(h, u.user.id)).toHaveLength(1);
  });
});

describe('worker interruption and restart', () => {
  it('jobs queued while no worker is running are processed by the next worker, exactly once', async () => {
    // Stop every worker from the previous suite: this scenario needs a queue with nobody consuming it.
    for (const app of openApps.splice(0)) await app.close();
    const producerOnly = await boot({ runJobs: false });
    const { u } = await userWithWalletRule(producerOnly, 10_000);
    expect((await postWebhook(producerOnly, chargeSuccess(u.customerCode, 40_000))).status).toBe(200);
    expect(await payments(producerOnly, u.user.id)).toBe(0); // nobody has processed it yet
    expect(await queue.getWaitingCount()).toBeGreaterThanOrEqual(1);
    await producerOnly.close();
    openApps.splice(openApps.indexOf(producerOnly), 1);

    const restarted = await boot({ prepare: false });
    await waitFor(() => runs(restarted, u.user.id), (r) => r.length === 1 && r[0]!.status === 'SUCCESSFUL', 'restarted worker to split');
    await new Promise((r) => setTimeout(r, 1500));
    expect(await payments(restarted, u.user.id)).toBe(1);
    expect(await runs(restarted, u.user.id)).toHaveLength(1);
  });
});

const container = process.env.REDIS_CONTAINER;
describe.skipIf(!container)('real Redis outage (local only: set REDIS_CONTAINER to the docker container name)', () => {
  it('acknowledges the webhook during the outage and credits it from the database after Redis returns', async () => {
    const h = await boot({});
    const { u } = await userWithWalletRule(h, 10_000);
    execFileSync('docker', ['stop', container!]);
    try {
      const started = Date.now();
      const hook = await postWebhook(h, chargeSuccess(u.customerCode, 60_000));
      expect(hook.status).toBe(200);
      expect(Date.now() - started).toBeLessThan(15_000);
      expect(await payments(h, u.user.id)).toBe(0);
    } finally {
      execFileSync('docker', ['start', container!]);
    }
    await waitFor(async () => redis.ping().catch(() => 'down'), (p) => p === 'PONG', 'redis back', 30_000);
    await h.app.get(EventsService).sweep(0);
    expect(await payments(h, u.user.id)).toBe(1);
    await waitFor(() => runs(h, u.user.id), (r) => r.length === 1, 'split after recovery');
  }, 90_000);
});

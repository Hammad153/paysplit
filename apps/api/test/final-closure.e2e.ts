import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditLog, Notification, User } from '../src/entities';
import { AuthService } from '../src/modules/auth/auth.service';
import { api, bootApp, chargeSuccess, createUser, type Harness, postWebhook, type TestUser } from './helpers/app';

let h: Harness;
let admin: TestUser;
beforeAll(async () => {
  h = await bootApp();
  admin = await createUser(h);
  await h.ds.getRepository(User).update({ id: admin.user.id }, { role: 'ADMIN' });
}, 120_000);
afterAll(async () => {
  await h?.close();
});

async function userWithRules() {
  const u = await createUser(h);
  const wallet = await api(h, u).post('/wallets', { name: 'Pot one', category: 'SAVINGS' });
  const wallet2 = await api(h, u).post('/wallets', { name: 'Pot two', category: 'TRAVEL' });
  const ok = await api(h, u).post('/rules', { name: 'Fits', destinationType: 'WALLET', destinationId: wallet.body.id, method: 'FIXED', value: 12_345, priority: 1 });
  const big = await api(h, u).post('/rules', { name: 'Too big', destinationType: 'WALLET', destinationId: wallet2.body.id, method: 'FIXED', value: 9_000_000, priority: 2 });
  expect(big.status, JSON.stringify(big.body)).toBe(201);
  await api(h, u).post(`/rules/${ok.body.id}/activate`);
  await api(h, u).post(`/rules/${big.body.id}/activate`);
  return { u, ok: ok.body.id as string, big: big.body.id as string };
}

describe('FR-17 per-rule execution history and FR-21 dashboard totals', () => {
  it('lists every execution of a rule, keeps it after deletion, and hides it from other users', async () => {
    const { u, ok, big } = await userWithRules();
    await postWebhook(h, chargeSuccess(u.customerCode, 80_000));

    const fits = await api(h, u).get(`/rules/${ok}/executions`);
    expect(fits.status).toBe(200);
    expect(fits.body.total).toBe(1);
    expect(fits.body.items[0]).toMatchObject({ status: 'SUCCESS', amountKobo: 12_345, salaryKobo: 80_000 });

    const skipped = await api(h, u).get(`/rules/${big}/executions`);
    expect(skipped.body.items[0]).toMatchObject({ status: 'SKIPPED_INSUFFICIENT_FUNDS', reason: expect.stringMatching(/insufficient funds/i) });

    const stranger = await createUser(h);
    expect((await api(h, stranger).get(`/rules/${ok}/executions`)).body.total).toBe(0);

    await api(h, u).post(`/rules/${ok}/pause`);
    const del = await api(h, u).delete(`/rules/${ok}`);
    expect(del.status, JSON.stringify(del.body)).toBeLessThan(300);
    expect((await api(h, u).get(`/rules/${ok}/executions`)).body.total).toBe(1);
  });

  it('dashboard totals count confirmed salary and only successful allocations', async () => {
    const { u } = await userWithRules();
    await postWebhook(h, chargeSuccess(u.customerCode, 80_000));
    await postWebhook(h, chargeSuccess(u.customerCode, 50_000));
    const d = await api(h, u).get('/dashboard');
    expect(d.body.totalSalaryReceivedKobo).toBe(130_000);
    expect(d.body.totalAllocatedKobo).toBe(2 * 12_345); // the oversized rule was skipped both times
    const empty = await api(h, await createUser(h)).get('/dashboard');
    expect(empty.body).toMatchObject({ totalSalaryReceivedKobo: 0, totalAllocatedKobo: 0 });
  });
});

describe('FR-24 per-category notification preferences', () => {
  it('stores switches, only for optional categories, and skips email for a switched-off category', async () => {
    const quiet = await createUser(h);
    const loud = await createUser(h);
    expect((await api(h, quiet).patch('/me/profile', { notificationPrefs: { KYC_RESULT: false } })).status).toBe(422);
    const set = await api(h, quiet).patch('/me/profile', { notificationPrefs: { SALARY_RECEIVED: false } });
    expect(set.status).toBe(200);
    expect(set.body.notificationPrefs).toEqual({ SALARY_RECEIVED: false });
    const more = await api(h, quiet).patch('/me/profile', { notificationPrefs: { MONTHLY_SUMMARY: false } });
    expect(more.body.notificationPrefs).toEqual({ SALARY_RECEIVED: false, MONTHLY_SUMMARY: false });

    await postWebhook(h, chargeSuccess(quiet.customerCode, 10_000));
    await postWebhook(h, chargeSuccess(loud.customerCode, 10_000));
    const status = async (u: TestUser) => (await h.ds.getRepository(Notification).findOneByOrFail({ userId: u.user.id, kind: 'SALARY_RECEIVED' })).emailStatus;
    expect(await status(quiet)).toBe('SKIPPED');
    expect(await status(loud)).not.toBe('SKIPPED');
  });
});

describe('FR-25 sensitive profile changes need the password', () => {
  it('requires the current password to replace an existing phone number, and audits it', async () => {
    const u = await createUser(h);
    const hash = await h.app.get(AuthService).hashPassword('Str0ng-Passw0rd!');
    await h.ds.getRepository(User).update({ id: u.user.id }, { passwordHash: hash });

    const first = await api(h, u).patch('/me/profile', { phoneNumber: '08031234567' }); // nothing on file yet
    expect(first.status).toBe(200);
    expect((await api(h, u).patch('/me/profile', { phoneNumber: '08031234567', expectedSalaryDay: 20 })).status).toBe(200); // unchanged number
    expect((await api(h, u).patch('/me/profile', { phoneNumber: '08121234567' })).status).toBe(403);
    expect((await api(h, u).patch('/me/profile', { phoneNumber: '08121234567', currentPassword: 'Wrong-Passw0rd!' })).status).toBe(403);
    const done = await api(h, u).patch('/me/profile', { phoneNumber: '08121234567', currentPassword: 'Str0ng-Passw0rd!' });
    expect(done.status).toBe(200);
    expect(await h.ds.getRepository(AuditLog).count({ where: { userId: u.user.id, action: 'profile.phone_changed' } })).toBe(1);
  });
});

describe('FR-30 / FR-31 admin audit log, verification counts and payment filters', () => {
  it('serves a paginated audit log to admins only', async () => {
    const u = await createUser(h);
    const bystander = await createUser(h);
    await api(h, admin).post(`/admin/users/${u.user.id}/disable`);
    const log = await api(h, admin).get('/admin/audit-logs?pageSize=5');
    expect(log.status).toBe(200);
    expect(log.body.items.length).toBeLessThanOrEqual(5);
    expect(log.body.items[0]).toHaveProperty('action');
    expect(log.body.total).toBeGreaterThan(0);
    expect((await api(h, admin).get('/admin/audit-logs?action=no.such.action')).body.total).toBe(0);
    expect((await api(h, bystander).get('/admin/audit-logs')).status).toBe(404);
  });

  it('reports unverified users beside verified ones', async () => {
    await createUser(h, 'NOT_STARTED');
    const s = await api(h, admin).get('/admin/stats');
    expect(s.body.unverifiedUsers).toBe(s.body.users - s.body.verifiedUsers);
    expect(s.body.unverifiedUsers).toBeGreaterThan(0);
  });

  it('filters salary payments by date and split status', async () => {
    const { u } = await userWithRules();
    await postWebhook(h, chargeSuccess(u.customerCode, 80_000));
    const today = new Date().toISOString().slice(0, 10);
    const inRange = await api(h, admin).get(`/admin/salary-payments?from=${today}&to=${today}&pageSize=100`);
    expect(inRange.body.total).toBeGreaterThan(0);
    expect((await api(h, admin).get('/admin/salary-payments?from=2001-01-01&to=2001-01-31')).body.total).toBe(0);
    const split = await api(h, admin).get('/admin/salary-payments?status=PARTIALLY_COMPLETED&pageSize=100');
    expect(split.body.items.length).toBeGreaterThan(0);
    for (const p of split.body.items) expect(p.run?.status).toBe('PARTIALLY_COMPLETED');
    const unsplit = await api(h, admin).get('/admin/salary-payments?status=NOT_SPLIT&pageSize=100');
    for (const p of unsplit.body.items) expect(p.run).toBeNull();
  });
});

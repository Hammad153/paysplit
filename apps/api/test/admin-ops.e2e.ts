import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditLog, Transfer, User } from '../src/entities';
import { SUPPORT_REQUESTS_PER_DAY } from '../src/modules/support/support.service';
import { api, bootApp, chargeSuccess, createUser, type Harness, nextIp, postWebhook, type TestUser } from './helpers/app';

let h: Harness;
let admin: TestUser;
let verified: TestUser;
let newcomer: TestUser;

beforeAll(async () => {
  h = await bootApp();
  admin = await createUser(h);
  await h.ds.getRepository(User).update({ id: admin.user.id }, { role: 'ADMIN' });
  verified = await createUser(h, 'APPROVED');
  await h.ds.getRepository(User).update({ id: verified.user.id }, { country: 'NG', phoneNumber: '08031234567' });
  newcomer = await createUser(h, 'NOT_STARTED');
  await h.ds.getRepository(User).update({ id: newcomer.user.id }, { emailVerifiedAt: null });
}, 120_000);
afterAll(async () => {
  await h?.close();
});

const anon = () => request(h.app.getHttpServer());
const patch = (u: TestUser, path: string, body: object) =>
  anon().patch(path).set('Cookie', u.cookie).set('X-Requested-With', 'paysplit').set('X-Forwarded-For', nextIp()).send(body);

describe('admin routes refuse everyone but admins', () => {
  for (const path of ['/admin/metrics', '/admin/reconciliation', '/admin/support-requests']) {
    it(`${path}: anonymous 401, user 404 (hidden), admin 200`, async () => {
      expect((await anon().get(path)).status).toBe(401);
      expect((await api(h, verified).get(path)).status).toBe(404);
      expect((await api(h, admin).get(path)).status).toBe(200);
    });
  }
  it('PATCH /admin/me: anonymous 401, user 404 (hidden)', async () => {
    expect((await anon().patch('/admin/me').set('X-Requested-With', 'paysplit').send({ firstName: 'Ada', lastName: 'Obi', phoneNumber: null })).status).toBe(401);
    expect((await patch(verified, '/admin/me', { firstName: 'Ada', lastName: 'Obi', phoneNumber: null })).status).toBe(404);
  });
});

describe('PRD 4.2 success metrics', () => {
  it('reports all fourteen metrics with a definition and an owner, counted from the records', async () => {
    const w = await api(h, verified).post('/wallets', { name: 'Rent', category: 'RENT' });
    expect(w.status, JSON.stringify(w.body)).toBe(201);
    const r = await api(h, admin).get('/admin/metrics?window=30');
    expect(r.status).toBe(200);
    expect(r.body.window).toBe('30');
    expect(r.body.metrics).toHaveLength(14);
    for (const m of r.body.metrics) {
      expect(m.definition.length).toBeGreaterThan(10);
      expect(m.owner).toBeTruthy();
    }
    const by = Object.fromEntries(r.body.metrics.map((m: { key: string }) => [m.key, m]));
    // Two new user accounts (the admin is not counted): one finished sign-up and verified everything.
    expect(by.signup_completion).toMatchObject({ numerator: 1, denominator: 2, value: 50 });
    expect(by.email_verification).toMatchObject({ numerator: 1, denominator: 2, value: 50 });
    expect(by.kyc_completion).toMatchObject({ numerator: 1, denominator: 1, value: 100 });
    expect(by.account_provisioning).toMatchObject({ numerator: 1, denominator: 1, value: 100 });
    expect(by.wallet_creation).toMatchObject({ numerator: 1, denominator: 2, value: 50 });
    expect(by.beneficiary_setup).toMatchObject({ numerator: 0, value: 0 });
    expect(by.duplicate_execution).toMatchObject({ kind: 'count', value: 0 });
    expect(by.split_success.value).toBeNull(); // no runs yet: nothing to measure, not 0%
  });

  it('rejects an unknown window', async () => {
    expect((await api(h, admin).get('/admin/metrics?window=365')).status).toBe(422);
  });
});

describe('support requests (support contact rate)', () => {
  it('a user can contact support; bad input is refused; the daily cap holds under concurrent submits', async () => {
    expect((await api(h, verified).post('/support/requests', { category: 'TRANSFERS', message: 'short' })).status).toBe(422);
    expect((await api(h, verified).post('/support/requests', { category: 'NOPE', message: 'My transfer has not arrived yet.' })).status).toBe(422);
    expect((await anon().post('/support/requests').set('X-Requested-With', 'paysplit').send({ category: 'OTHER', message: 'Hello there, I need help.' })).status).toBe(401);
    const rs = await Promise.all(
      Array.from({ length: SUPPORT_REQUESTS_PER_DAY + 3 }, (_, i) => api(h, verified).post('/support/requests', { category: 'TRANSFERS', message: `My transfer has not arrived yet (${i}).` })),
    );
    expect(rs.filter((r) => r.status === 201)).toHaveLength(SUPPORT_REQUESTS_PER_DAY);
    for (const r of rs.filter((x) => x.status !== 201)) expect(r.body.code).toBe('SUPPORT_LIMIT');

    const list = await api(h, admin).get('/admin/support-requests?category=TRANSFERS');
    expect(list.body.total).toBe(SUPPORT_REQUESTS_PER_DAY);
    expect(list.body.items[0].userEmail).toBe(verified.user.email);

    const metrics = await api(h, admin).get('/admin/metrics?window=7');
    const support = metrics.body.metrics.find((m: { key: string }) => m.key === 'support_contact');
    expect(support).toMatchObject({ numerator: 1, denominator: 2, value: 50, breakdown: { TRANSFERS: SUPPORT_REQUESTS_PER_DAY } });
  });
});

describe('FR-33 admin profile', () => {
  it('an admin edits their own name and phone; the audit entry names the fields, not the phone number', async () => {
    const r = await patch(admin, '/admin/me', { firstName: 'Ada', lastName: 'Okafor', phoneNumber: '+234 803 555 1212' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const row = await h.ds.getRepository(User).findOneByOrFail({ id: admin.user.id });
    expect([row.firstName, row.lastName, row.phoneNumber]).toEqual(['Ada', 'Okafor', '08035551212']);
    const log = await h.ds.getRepository(AuditLog).findOneByOrFail({ userId: admin.user.id, action: 'admin.profile_updated' });
    expect(JSON.stringify(log.meta)).not.toContain('5551212');
    expect((await patch(admin, '/admin/me', { firstName: 'A', lastName: 'Okafor', phoneNumber: null })).status).toBe(422);
    expect((await patch(admin, '/admin/me', { firstName: 'Ada', lastName: 'Okafor', phoneNumber: '12345' })).status).toBe(422);
  });
});

describe('scope §5 reconciliation view', () => {
  it('is clean on a healthy ledger, then lists a held transfer and a cached balance that drifted', async () => {
    const u = await createUser(h);
    const clean = await api(h, admin).get('/admin/reconciliation');
    expect(clean.body.clean).toBe(true);

    // A real pay-in and payout, then the provider cannot confirm the payout: it is held, not refunded.
    const b = await api(h, u).post('/beneficiaries', { bankCode: '058', accountNumber: '2000000001', name: 'Mum', category: 'FAMILY' });
    const rule = await api(h, u).post('/rules', { name: 'Mum', destinationType: 'BENEFICIARY', destinationId: b.body.id, method: 'FIXED', value: 5_000, priority: 1 });
    await api(h, u).post(`/rules/${rule.body.id}/activate`);
    await postWebhook(h, chargeSuccess(u.customerCode, 20_000));
    const t = await h.ds.getRepository(Transfer).findOneByOrFail({ userId: u.user.id });
    await h.ds.getRepository(Transfer).update({ id: t.id }, { status: 'UNCONFIRMED' });
    await h.ds.query(`UPDATE ledger_accounts SET balance_kobo = balance_kobo + 1 WHERE code = (SELECT code FROM ledger_accounts WHERE user_id = $1 LIMIT 1)`, [u.user.id]);

    const r = await api(h, admin).get('/admin/reconciliation');
    expect(r.body.clean).toBe(false);
    expect(r.body.heldTransfers.map((x: { reference: string }) => x.reference)).toContain(t.reference);
    expect(r.body.heldTransfers[0].amountKobo).toBe(5_000);
    expect(r.body.balanceMismatches).toHaveLength(1);
    expect(r.body.balanceMismatches[0].cachedKobo - r.body.balanceMismatches[0].entriesKobo).toBe(1);
    expect(r.body.unbalancedTransactions).toEqual([]);
  });
});


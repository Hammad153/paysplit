import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditLog } from '../src/entities';
import { api, bootApp, createUser, type Harness } from './helpers/app';

let h: Harness;
beforeAll(async () => {
  h = await bootApp();
});
afterAll(async () => {
  await h?.close();
});

const NUMBER = '3141592653';

describe('beneficiary account numbers are masked by default', () => {
  it('list, detail, create and update never return the full number; reveal is owner-only and audited', async () => {
    const u = await createUser(h);
    const other = await createUser(h);
    const created = await api(h, u).post('/beneficiaries', { bankCode: '058', accountNumber: NUMBER, name: 'Dad', category: 'FAMILY' });
    expect(created.status).toBe(201);
    expect(JSON.stringify(created.body)).not.toContain(NUMBER);
    expect(created.body.accountLast4).toBe('2653');

    const list = await api(h, u).get('/beneficiaries');
    expect(JSON.stringify(list.body)).not.toContain(NUMBER);
    const detail = await api(h, u).get(`/beneficiaries/${created.body.id}`);
    expect(JSON.stringify(detail.body)).not.toContain(NUMBER);
    expect(detail.body.accountNumber).toMatch(/^•+2653$/);
    const patched = await api(h, u).patch(`/beneficiaries/${created.body.id}`, { narration: 'Rent' });
    expect(JSON.stringify(patched.body)).not.toContain(NUMBER);

    const reveal = await api(h, u).get(`/beneficiaries/${created.body.id}/account-number`);
    expect(reveal.status).toBe(200);
    expect(reveal.body.accountNumber).toBe(NUMBER);
    expect((await api(h, other).get(`/beneficiaries/${created.body.id}/account-number`)).status).toBe(404);
    const audited = await h.ds.getRepository(AuditLog).findBy({ userId: u.user.id, action: 'beneficiary.account_number_revealed' });
    expect(audited).toHaveLength(1);
  });
});

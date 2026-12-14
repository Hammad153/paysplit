import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ProvidersService } from '../src/core/providers.service';
import { DOJAH_SANDBOX_IDS, DojahVerificationProvider } from '../src/providers/dojah.provider';
import { KycCheck, User } from '../src/entities';
import { KYC_ATTEMPTS_PER_DAY } from '../src/modules/onboarding/kyc.service';
import { api, bootApp, createUser, type Harness } from './helpers/app';

let h: Harness;
beforeAll(async () => {
  h = await bootApp();
}, 120_000);
afterAll(async () => {
  await h?.close();
});

async function unverified(status: User['kycStatus'] = 'NOT_STARTED') {
  const u = await createUser(h, status);
  await h.ds.getRepository(User).update({ id: u.user.id }, { country: 'NG', phoneNumber: '08031234567' });
  return u;
}
const submit = (u: Awaited<ReturnType<typeof unverified>>, idNumber: string) => api(h, u).post('/kyc/identity', { idType: 'NIN', idNumber });

describe('KYC identity submission', () => {
  it('cannot be resubmitted while a review is pending', async () => {
    const u = await unverified('PENDING_REVIEW');
    const r = await submit(u, '12345678901');
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('KYC_IN_REVIEW');
    expect(await h.ds.getRepository(KycCheck).count({ where: { userId: u.user.id } })).toBe(0);
  });

  it(`is capped at ${KYC_ATTEMPTS_PER_DAY} provider lookups per day`, async () => {
    const u = await unverified();
    for (let i = 0; i < KYC_ATTEMPTS_PER_DAY; i++) expect((await submit(u, `1000000000${i}`)).status).toBe(200);
    const over = await submit(u, '10000000009');
    expect(over.status).toBe(429);
    expect(over.body.code).toBe('KYC_TOO_MANY_ATTEMPTS');
    expect(await h.ds.getRepository(KycCheck).count({ where: { userId: u.user.id } })).toBe(KYC_ATTEMPTS_PER_DAY);
  });

  it('one ID number cannot verify a second account, and the full number is never stored', async () => {
    const a = await unverified();
    const b = await unverified();
    expect((await submit(a, '55555555555')).status).toBe(200);
    expect((await submit(a, '55555555555')).status).toBe(200); // the owner may retry with their own ID
    const r = await submit(b, '55555555555');
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('ID_ALREADY_USED');
    const rows = await h.ds.query(`SELECT id_hash, id_last4 FROM kyc_checks WHERE user_id = $1`, [a.user.id]);
    for (const row of rows) {
      expect(row.id_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(row.id_hash).not.toContain('55555555555');
      expect(row.id_last4).toBe('5555');
    }
  });
});

describe('Dojah sandbox test numbers', () => {
  async function withDojah(baseUrl: string, run: () => Promise<void>) {
    const dojah = new DojahVerificationProvider('app', 'key', baseUrl);
    // Only the network call is faked: the sandbox record is the fictional John Doe Musa.
    vi.spyOn(dojah, 'lookupIdentity').mockResolvedValue({ firstName: 'John', lastName: 'Musa', dateOfBirth: null, providerRef: null });
    const spy = vi.spyOn(h.app.get(ProvidersService), 'verificationFor').mockReturnValue(dojah);
    try {
      await run();
    } finally {
      spy.mockRestore();
    }
  }
  async function johnMusa() {
    const u = await unverified();
    await h.ds.getRepository(User).update({ id: u.user.id }, { firstName: 'John', lastName: 'Musa' });
    return u;
  }

  it('the shared sandbox NIN verifies any number of test accounts, even after one is approved', async () => {
    await withDojah('https://sandbox.dojah.io', async () => {
      const first = await johnMusa();
      expect((await submit(first, DOJAH_SANDBOX_IDS.NIN)).status).toBe(200);
      await h.ds.query(`UPDATE kyc_checks SET status = 'APPROVED' WHERE user_id = $1`, [first.user.id]);
      for (let i = 0; i < 3; i++) {
        const next = await johnMusa();
        const r = await submit(next, DOJAH_SANDBOX_IDS.NIN);
        expect(r.status, JSON.stringify(r.body)).toBe(200);
        await h.ds.query(`UPDATE kyc_checks SET status = 'APPROVED' WHERE user_id = $1`, [next.user.id]);
      }
      const hashes = await h.ds.query(`SELECT count(*)::int AS n FROM kyc_checks WHERE id_last4 = $1 AND id_hash IS NOT NULL`, [DOJAH_SANDBOX_IDS.NIN.slice(-4)]);
      expect(hashes[0].n).toBe(0);
    });
  });

  it('against the live host the same number keeps the one-account rule', async () => {
    await withDojah('https://api.dojah.io', async () => {
      const a = await johnMusa();
      const b = await johnMusa();
      expect((await submit(a, DOJAH_SANDBOX_IDS.NIN)).status).toBe(200);
      const r = await submit(b, DOJAH_SANDBOX_IDS.NIN);
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('ID_ALREADY_USED');
    });
  });
});

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256 } from '../src/common/crypto';
import { EmailCode, User } from '../src/entities';
import { AuthService } from '../src/modules/auth/auth.service';
import { api, bootApp, createUser, type Harness, nextIp } from './helpers/app';

let h: Harness;
beforeAll(async () => {
  h = await bootApp();
}, 120_000);
afterAll(async () => {
  await h?.close();
});

const PASSWORD = 'Str0ng-Passw0rd!';
const post = (path: string, body: object) => request(h.app.getHttpServer()).post(path).set('X-Requested-With', 'paysplit').set('X-Forwarded-For', nextIp()).send(body);

async function userWithPassword(patch: Partial<User> = {}) {
  const u = await createUser(h);
  const passwordHash = await h.app.get(AuthService).hashPassword(PASSWORD);
  await h.ds.getRepository(User).update({ id: u.user.id }, { passwordHash, ...patch });
  return u;
}

describe('sign-in does not reveal which accounts exist', () => {
  it('a locked account answers a wrong password exactly like an unknown email', async () => {
    const u = await userWithPassword({ lockedUntil: new Date(Date.now() + 10 * 60_000) });
    const unknown = await post('/auth/login', { email: 'nobody-here@example.test', password: 'Wrong-Passw0rd!' });
    const lockedWrong = await post('/auth/login', { email: u.user.email, password: 'Wrong-Passw0rd!' });
    expect(lockedWrong.status).toBe(unknown.status);
    expect(lockedWrong.body.code).toBe(unknown.body.code);
    expect(lockedWrong.body.code).toBe('INVALID_CREDENTIALS');
    const lockedRight = await post('/auth/login', { email: u.user.email, password: PASSWORD });
    expect(lockedRight.status).toBe(423);
  });

  it('a disabled account only says so to someone with the right password', async () => {
    const u = await userWithPassword({ disabledAt: new Date() });
    const wrong = await post('/auth/login', { email: u.user.email, password: 'Wrong-Passw0rd!' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    const right = await post('/auth/login', { email: u.user.email, password: PASSWORD });
    expect(right.status).toBe(403);
    expect(right.body.code).toBe('ACCOUNT_DISABLED');
  });

  it('asking for a verification code twice in a minute gives the same answer as for an unknown email', async () => {
    const u = await userWithPassword({ emailVerifiedAt: null });
    const first = await post('/auth/resend-code', { email: u.user.email });
    const second = await post('/auth/resend-code', { email: u.user.email });
    const unknown = await post('/auth/resend-code', { email: 'nobody-here@example.test' });
    expect([first.status, second.status, unknown.status]).toEqual([200, 200, 200]);
    expect(await h.ds.getRepository(EmailCode).count({ where: { userId: u.user.id, purpose: 'VERIFY' } })).toBe(1);
  });
});

describe('password changes end older credentials', () => {
  it('a reset code issued before a password change no longer works after it', async () => {
    const u = await userWithPassword();
    await h.ds.getRepository(EmailCode).insert({ userId: u.user.id, purpose: 'RESET', codeHash: sha256('482913'), expiresAt: new Date(Date.now() + 10 * 60_000) });
    const changed = await api(h, u).post('/auth/change-password', { currentPassword: PASSWORD, newPassword: 'An0ther-Passw0rd!' });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    const reset = await post('/auth/reset-password', { email: u.user.email, code: '482913', password: 'Th1rd-Passw0rd!', confirmPassword: 'Th1rd-Passw0rd!' });
    expect(reset.status).toBe(400);
    const login = await post('/auth/login', { email: u.user.email, password: 'An0ther-Passw0rd!' });
    expect(login.status).toBe(200);
  });
});

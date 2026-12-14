import { createHash } from 'node:crypto';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import pg from 'pg';
import { E2E_DATABASE_URL } from '../../playwright.config';

export const PASSWORD = 'Browser-Test-Pass-1';
export const OTP = '424242';

let pool: pg.Pool | undefined;
export const db = () => (pool ??= new pg.Pool({ connectionString: E2E_DATABASE_URL, max: 2 }));
export const emailFor = (tag: string) => `${tag}-${Date.now()}-${Math.floor(Math.random() * 1e5)}@browser.test`;

/**
 * The log mail adapter never exposes codes, and real ones are hashed in the database. Tests replace the
 * newest code for an address with a known one (same sha256 scheme the API checks), which keeps the verification
 * flow itself fully real.
 */
export async function setKnownCode(email: string, purpose: 'VERIFY' | 'RESET' = 'VERIFY') {
  const hash = createHash('sha256').update(OTP).digest('hex');
  const res = await db().query(
    `UPDATE email_codes SET code_hash = $2 WHERE id = (
       SELECT c.id FROM email_codes c JOIN users u ON u.id = c.user_id
       WHERE u.email = $1 AND c.purpose = $3 AND c.used_at IS NULL ORDER BY c.created_at DESC LIMIT 1)`,
    [email, hash, purpose],
  );
  expect(res.rowCount, `no active ${purpose} code for ${email}`).toBe(1);
}

const csrf = { 'X-Requested-With': 'paysplit' };

/** Registers, verifies and sets a password through the real API (via the web proxy). Leaves the context signed in. */
export async function createAccount(request: APIRequestContext, tag = 'user') {
  const email = emailFor(tag);
  const reg = await request.post('/api/auth/register', { headers: csrf, data: { firstName: 'Browser', lastName: 'Tester', email, password: PASSWORD, confirmPassword: PASSWORD } });
  expect(reg.ok(), await reg.text()).toBeTruthy();
  await setKnownCode(email);
  const ver = await request.post('/api/auth/verify-email', { headers: csrf, data: { email, code: OTP } });
  expect(ver.ok(), await ver.text()).toBeTruthy();
  return { email };
}

export async function api<T = unknown>(request: APIRequestContext, method: 'get' | 'post' | 'patch' | 'delete', path: string, data?: object): Promise<T> {
  const res = await request[method](`/api${path}`, { headers: csrf, data });
  expect(res.ok(), `${method.toUpperCase()} ${path}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return (res.status() === 204 ? undefined : await res.json()) as T;
}

/** No horizontal scrolling at this viewport: a layout regression guard. */
export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'page scrolls horizontally').toBeLessThanOrEqual(1);
}

const SELFIE = 'A'.repeat(1500); // the local KYC adapter accepts any well-formed image

/** Completes profile and identity checks through the real API, then waits for the salary account to be provisioned. */
export async function onboard(request: APIRequestContext) {
  await api(request, 'patch', '/me/profile', { phoneNumber: '08031234567', expectedSalaryDay: 25, employerName: 'Browser Ltd', monthlySalaryKobo: 50_000_000 });
  await api(request, 'post', '/kyc/identity', { idType: 'BVN', idNumber: String(10_000_000_000 + Math.floor(Math.random() * 8e9)), dateOfBirth: '1990-01-01' });
  await api(request, 'post', '/kyc/liveness', { selfieImage: SELFIE });
  await expect
    .poll(async () => (await api<{ collectionAccount: { status: string } | null }>(request, 'get', '/dashboard')).collectionAccount?.status, { timeout: 30_000 })
    .toBe('ACTIVE');
}

/** Signs an admin in on its own context and sends a simulated pay-in to the user (local adapters only). */
export async function adminPayIn(playwright: import('@playwright/test').PlaywrightWorkerArgs['playwright'], baseURL: string, email: string, amountKobo: number) {
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = await import('../../playwright.config');
  const admin = await playwright.request.newContext({ baseURL });
  await api(admin, 'post', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  const users = await api<{ items: { id: string; email: string }[] }>(admin, 'get', `/admin/users?search=${encodeURIComponent(email)}`);
  const id = users.items.find((u) => u.email === email)?.id;
  expect(id, 'admin could not find the user').toBeTruthy();
  await api(admin, 'post', '/admin/test-pay-in', { userId: id, amountKobo });
  await admin.dispose();
}
